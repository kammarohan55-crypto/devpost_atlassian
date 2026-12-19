import { hashText } from './text';
import type { Conflict, Decision, RelatedDecision, Verdict, VerdictSource, VerdictStatus } from './types';

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const DECISION_ID_RE = /^DEC-\d+$/;
const PLAIN_CONFLICT_RE = /^\s*(DEC-\d+)\s*[:\-–]\s*(.+)$/i;
const FINGERPRINT_RE = /^[0-9a-f]{8}$/;
const MAX_REASON = 500;
const MAX_CONFLICTS = 20;
const MAX_JUDGED = 40;

/** What a decision rules out, as a short hash: its statement, rejected alternatives and watch terms. */
export function decisionFingerprint(d: Decision): string {
  return hashText(JSON.stringify([d.statement, d.rejectedAlternatives, d.watchTerms]));
}

function normaliseKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.trim().toUpperCase();
  return ISSUE_KEY_RE.test(key) ? key : null;
}

/**
 * Picks the issue key to act on. The Rovo context is deterministic, so it wins.
 * The LLM-generated input is only a fallback and must look like a real key.
 */
export function resolveIssueKey(inputKey: unknown, contextKey: unknown): string | null {
  return normaliseKey(contextKey) ?? normaliseKey(inputKey);
}

/** Normalises a decision id such as "dec-7" to "DEC-7", or returns null. */
export function normaliseDecisionId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim().toUpperCase();
  return DECISION_ID_RE.test(id) ? id : null;
}

function toConflict(decisionId: unknown, reason: unknown): Conflict | null {
  const id = normaliseDecisionId(decisionId);
  if (!id || typeof reason !== 'string') return null;
  const text = reason.trim().slice(0, MAX_REASON);
  if (text.length === 0) return null;
  return { decisionId: id, reason: text };
}

/**
 * Parses the agent's `conflicts` input. Accepts a JSON array of
 * { decisionId, reason } or the plain-text form "DEC-7: reason; DEC-3: reason".
 */
export function parseConflicts(raw: unknown): Conflict[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  const text = raw.trim();

  let candidates: Array<Conflict | null> = [];
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) {
        candidates = parsed.map((item) =>
          item && typeof item === 'object'
            ? toConflict((item as Record<string, unknown>).decisionId, (item as Record<string, unknown>).reason)
            : null,
        );
      }
    } catch {
      // Not valid JSON: fall through to the plain-text parser.
    }
  }

  if (candidates.length === 0) {
    candidates = text.split(/[;\n]/).map((segment) => {
      const match = PLAIN_CONFLICT_RE.exec(segment);
      return match ? toConflict(match[1], match[2]) : null;
    });
  }

  const seen = new Set<string>();
  return candidates
    .filter((c): c is Conflict => c !== null)
    .filter((c) => (seen.has(c.decisionId) ? false : (seen.add(c.decisionId), true)))
    .slice(0, MAX_CONFLICTS);
}

export type DeepInputResult =
  | { ok: true; status: 'clear' | 'conflict'; conflicts: Conflict[]; summary: string | null }
  | { ok: false; error: string };

/**
 * Validates the agent's save-verdict inputs. Conflicts citing decisions that are not
 * Active in the register are dropped, so a hallucinated id can never block a transition.
 */
export function parseDeepInput(
  input: { status: unknown; conflicts?: unknown; summary?: unknown },
  activeIds: ReadonlySet<string>,
): DeepInputResult {
  const status = typeof input.status === 'string' ? input.status.trim().toLowerCase() : '';
  if (status !== 'clear' && status !== 'conflict') {
    return { ok: false, error: 'status must be "clear" or "conflict"' };
  }
  const conflicts =
    status === 'conflict' ? parseConflicts(input.conflicts).filter((c) => activeIds.has(c.decisionId)) : [];
  if (status === 'conflict' && conflicts.length === 0) {
    return {
      ok: false,
      error: 'a conflict verdict needs at least one Active decision, e.g. [{"decisionId":"DEC-7","reason":"..."}]',
    };
  }
  return { ok: true, status, conflicts, summary: cleanSummary(input.summary) };
}

const MAX_SUMMARY = 300;

function cleanSummary(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, MAX_SUMMARY);
  return text.length > 0 ? text : null;
}

type VerdictCore = Omit<Verdict, 'open' | 'decisionIdsText' | 'summary'> & { summary?: string | null };

/** Adds the derived fields that JQL and the workflow validator read. */
export function finalizeVerdict(core: VerdictCore): Verdict {
  const unresolved = (core.status === 'likely' || core.status === 'conflict') && !core.acknowledged;
  return {
    ...core,
    summary: core.summary ?? null,
    open: unresolved ? 'yes' : 'no',
    decisionIdsText: core.conflicts.map((c) => c.decisionId.replace('-', '')).join(' '),
  };
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function conflictList(value: unknown): Conflict[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const c = item as Record<string, unknown>;
      const id = normaliseDecisionId(c.decisionId);
      if (!id) return null;
      const conflict: Conflict = { decisionId: id, reason: typeof c.reason === 'string' ? c.reason : '' };
      if (typeof c.title === 'string') conflict.title = c.title;
      if (typeof c.matchedTerm === 'string') conflict.matchedTerm = c.matchedTerm;
      return conflict;
    })
    .filter((c): c is Conflict => c !== null);
}

function judgedMap(value: unknown, conflicts: Conflict[]): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  // A large candidate list must not crowd out the policies behind a workflow block.
  const keys = new Set([...conflicts.map((c) => c.decisionId), ...Object.keys(value)]);
  const judged: Record<string, string> = {};
  for (const key of [...keys].slice(0, MAX_JUDGED)) {
    const print = (value as Record<string, unknown>)[key];
    const id = normaliseDecisionId(key);
    if (id && typeof print === 'string' && FINGERPRINT_RE.test(print)) judged[id] = print;
  }
  return Object.keys(judged).length > 0 ? judged : undefined;
}

/** Reads a stored property value (version 1 from the spike, or version 2). */
export function coerceVerdict(raw: unknown): Verdict | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const status = v.status === 'conflict' || v.status === 'likely' || v.status === 'clear' ? v.status : null;
  if (!status) return null;
  const conflicts = conflictList(v.conflicts);
  const related = Array.isArray(v.related)
    ? (v.related as unknown[])
        .map((r) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : null))
        .filter((r): r is Record<string, unknown> => !!r && typeof r.decisionId === 'string')
        .map((r) => ({ decisionId: String(r.decisionId), title: typeof r.title === 'string' ? r.title : '' }))
    : [];
  return finalizeVerdict({
    version: 2,
    status: status as VerdictStatus,
    source: (v.source === 'instant' ? 'instant' : 'deep') as VerdictSource,
    checkedAt: typeof v.checkedAt === 'string' ? v.checkedAt : new Date(0).toISOString(),
    checkedBy: typeof v.checkedBy === 'string' ? v.checkedBy : null,
    textHash: typeof v.textHash === 'string' ? v.textHash : '',
    conflicts,
    related,
    dismissed: strings(v.dismissed),
    acknowledged: v.acknowledged === true,
    acknowledgedIds: strings(v.acknowledgedIds),
    acknowledgedBy: typeof v.acknowledgedBy === 'string' ? v.acknowledgedBy : null,
    acknowledgedAt: typeof v.acknowledgedAt === 'string' ? v.acknowledgedAt : null,
    acknowledgedReason: typeof v.acknowledgedReason === 'string' ? v.acknowledgedReason : null,
    summary: cleanSummary(v.summary),
    ...withJudged(judgedMap(v.judged, conflicts)),
  });
}

const withJudged = (judged: Record<string, string> | undefined) =>
  judged && Object.keys(judged).length > 0 ? { judged } : {};

/** Keeps an acknowledgement only while it still covers every conflict. */
function carryAcknowledgement(prev: Verdict | null, conflicts: Conflict[]) {
  const covered =
    !!prev &&
    prev.acknowledged &&
    conflicts.length > 0 &&
    conflicts.every((c) => prev.acknowledgedIds.includes(c.decisionId));
  return covered && prev
    ? {
        acknowledged: true,
        acknowledgedIds: prev.acknowledgedIds,
        acknowledgedBy: prev.acknowledgedBy,
        acknowledgedAt: prev.acknowledgedAt,
        acknowledgedReason: prev.acknowledgedReason,
      }
    : { acknowledged: false, acknowledgedIds: [], acknowledgedBy: null, acknowledgedAt: null, acknowledgedReason: null };
}

/**
 * The verdict after an instant (keyword) check. A Deep check result is kept while
 * the work item's text is unchanged, because it is the more precise judgement.
 */
export function nextInstantVerdict(
  prev: Verdict | null,
  input: { textHash: string; likely: Conflict[]; related: RelatedDecision[]; now: Date },
): Verdict {
  if (prev && prev.source === 'deep' && prev.textHash === input.textHash) return prev;
  const dismissed = prev?.dismissed ?? [];
  const conflicts = input.likely.filter((c) => !dismissed.includes(c.decisionId));
  return finalizeVerdict({
    version: 2,
    status: conflicts.length > 0 ? 'likely' : 'clear',
    source: 'instant',
    checkedAt: input.now.toISOString(),
    checkedBy: null,
    textHash: input.textHash,
    conflicts,
    related: input.related,
    dismissed,
    ...carryAcknowledgement(prev, conflicts),
  });
}

/** The verdict saved by the Rovo agent after a Deep check. */
export function nextDeepVerdict(
  prev: Verdict | null,
  input: {
    status: 'clear' | 'conflict';
    conflicts: Conflict[];
    textHash: string;
    now: Date;
    by: string | null;
    summary: string | null;
    /** Fingerprints of the decisions Rovo judged (see decisionFingerprint). */
    judged?: Record<string, string>;
  },
): Verdict {
  const conflicts = input.status === 'conflict' ? input.conflicts : [];
  return finalizeVerdict({
    version: 2,
    status: input.status,
    source: 'deep',
    checkedAt: input.now.toISOString(),
    checkedBy: input.by,
    textHash: input.textHash,
    conflicts,
    related: prev?.related ?? [],
    dismissed: (prev?.dismissed ?? []).filter((id) => !conflicts.some((c) => c.decisionId === id)),
    summary: input.summary,
    ...carryAcknowledgement(prev, conflicts),
    ...withJudged(input.judged),
  });
}

/**
 * Decisions the instant check had flagged that a Deep check then cleared.
 * They count as false alarms in decision health, a hint to sharpen watch terms.
 */
export function clearedByDeep(prev: Verdict | null, next: Verdict): string[] {
  if (!prev || prev.status === 'clear' || next.source !== 'deep') return [];
  const still = new Set(next.conflicts.map((c) => c.decisionId));
  return prev.conflicts.map((c) => c.decisionId).filter((id) => !still.has(id));
}

/** A person accepts the conflict as a deliberate exception. */
export function acknowledgeVerdict(v: Verdict, input: { by: string | null; reason: string; now: Date }): Verdict {
  return finalizeVerdict({
    ...v,
    acknowledged: true,
    acknowledgedIds: v.conflicts.map((c) => c.decisionId),
    acknowledgedBy: input.by,
    acknowledgedAt: input.now.toISOString(),
    acknowledgedReason: input.reason.trim().slice(0, 500),
  });
}

/** A person says one flagged decision does not apply to this work item. */
export function dismissInVerdict(v: Verdict, decisionId: string): Verdict {
  const conflicts = v.conflicts.filter((c) => c.decisionId !== decisionId);
  const dismissed = v.dismissed.includes(decisionId) ? v.dismissed : [...v.dismissed, decisionId];
  const status: VerdictStatus = conflicts.length > 0 ? v.status : 'clear';
  return finalizeVerdict({ ...v, status, conflicts, dismissed });
}

const ids = (list: Array<{ decisionId: string }>) => list.map((c) => c.decisionId).join(',');

/** True when two verdicts carry the same meaning, so a write can be skipped. */
export function sameVerdict(a: Verdict | null, b: Verdict | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.status === b.status &&
    a.source === b.source &&
    a.textHash === b.textHash &&
    a.acknowledged === b.acknowledged &&
    ids(a.conflicts) === ids(b.conflicts) &&
    ids(a.related) === ids(b.related) &&
    a.dismissed.join(',') === b.dismissed.join(',')
  );
}

/**
 * Expire a Deep check when a cited policy changes or leaves Active, or a new or
 * changed decision now flags this work. The text hash covers work item changes.
 */
export function deepVerdictStale(stored: Verdict | null, decisions: Decision[], likelyIds: string[]): boolean {
  if (!stored || stored.source !== 'deep') return false;
  const active = new Map(decisions.filter((d) => d.status === 'Active').map((d) => [d.id, d]));
  // Check citations directly. Removing a rejected term can remove the very match
  // that triggered the verdict. Legacy citations without fingerprints keep their
  // original lifetime while the decision remains Active.
  const cited = new Set<string>();
  for (const { decisionId } of stored.conflicts) {
    const decision = active.get(decisionId);
    if (!decision) return true;
    const previous = stored.judged?.[decisionId];
    if (previous !== undefined && previous !== decisionFingerprint(decision)) return true;
    cited.add(decisionId);
  }
  const checkedAt = Date.parse(stored.checkedAt);
  if (Number.isNaN(checkedAt)) return false;
  return likelyIds.some((id) => {
    const decision = active.get(id);
    if (!decision || cited.has(id) || !(Date.parse(decision.updatedAt) > checkedAt)) return false;
    return stored.judged?.[id] !== decisionFingerprint(decision);
  });
}

/** True when an open (unresolved) verdict cites any of the given decisions. */
export function citesAny(verdict: Verdict | null, decisionIds: ReadonlySet<string>): boolean {
  return !!verdict && verdict.open === 'yes' && verdict.conflicts.some((c) => decisionIds.has(c.decisionId));
}

/** How long the panel waits for the agent after someone starts a Deep check. */
export const DEEP_WAIT_MS = 3 * 60 * 1000;

/**
 * True while a Deep check that someone started recently has not saved its verdict yet.
 * The panel uses it to keep waiting after Jira reloads the panel (opening Rovo can do that).
 */
export function shouldWaitForDeep(verdict: Verdict, requestedAt: string | null, now: Date): boolean {
  const requested = requestedAt ? Date.parse(requestedAt) : Number.NaN;
  if (Number.isNaN(requested) || now.getTime() - requested > DEEP_WAIT_MS) return false;
  return verdict.source !== 'deep' || Date.parse(verdict.checkedAt) < requested;
}
