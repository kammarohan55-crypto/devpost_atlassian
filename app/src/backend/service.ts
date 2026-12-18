// Business operations shared by the Rovo actions, the MCP tools, the UI resolvers
// and the issue trigger. Every function returns { ok: false, error } instead of
// throwing, so callers can show the message to a person or an agent.

import type { Conflict, Decision, DecisionEventType, Verdict } from '../shared/types';
import { instantCheck, likelyReason } from '../shared/matcher';
import { hashText } from '../shared/text';
import {
  acknowledgeVerdict,
  citesAny,
  clearedByDeep,
  dismissInVerdict,
  nextDeepVerdict,
  nextInstantVerdict,
  normaliseDecisionId,
  parseDeepInput,
  sameVerdict,
} from '../shared/verdict';
import { newDecision, sampleToDecision, withEvent } from '../shared/decisionFactory';
import { normalizeDraft } from '../shared/decisionInput';
import { revisionDraft, type RevisionInput } from '../shared/revision';
import { SAMPLE_DECISIONS } from '../shared/sampleData';
import {
  claimFlag,
  clearDeepRequest,
  deleteDecision,
  deleteFlagMarkers,
  getDecision,
  insertDecision,
  insertSampleDecisions,
  listDecisions,
  saveDecision,
} from './store';
import { readIssue, readVerdict, searchOpenConflicts, writeVerdict, type Actor, type IssueText } from './jira';

export type Failure = { ok: false; error: string };
const fail = (error: string): Failure => ({ ok: false, error });

// ---------------------------------------------------------------------------
// Decision health: counters and a short history on each decision
// ---------------------------------------------------------------------------

async function recordEvent(
  decisionIds: string[],
  type: Extract<DecisionEventType, 'flagged' | 'acknowledged' | 'dismissed'>,
  event: { by: string | null; issueKey: string; note?: string },
): Promise<void> {
  const at = new Date().toISOString();
  for (const id of decisionIds) {
    const decision = await getDecision(id);
    if (!decision) continue;
    const stats = { ...decision.stats, [type]: decision.stats[type] + 1 };
    await saveDecision(withEvent({ ...decision, stats }, { at, type, ...event }));
  }
}

/** Counts a decision as "flagged" the first time a work item is flagged against it. */
async function recordNewFlags(prev: Verdict | null, next: Verdict, issueKey: string, by: string | null, note: string) {
  if (next.status === 'clear') return;
  const before = new Set(prev && prev.status !== 'clear' ? prev.conflicts.map((c) => c.decisionId) : []);
  const candidates = next.conflicts.map((c) => c.decisionId).filter((id) => !before.has(id));
  const claimed = await Promise.all(candidates.map((id) => claimFlag(id, issueKey)));
  const fresh = candidates.filter((_, i) => claimed[i]);
  if (fresh.length > 0) await recordEvent(fresh, 'flagged', { by, issueKey, note });
}

// ---------------------------------------------------------------------------
// Checking work items
// ---------------------------------------------------------------------------

export interface IssueCheck {
  issue: IssueText;
  verdict: Verdict;
  decisions: Decision[];
}

/**
 * Runs the instant (keyword) check on a work item and stores the verdict when its
 * meaning changed. A Deep check result is kept while the text is unchanged and
 * every decision it cites is still Active.
 */
export async function checkIssue(issueKey: string, readAs: Actor): Promise<{ ok: true; check: IssueCheck } | Failure> {
  const [issue, decisions, storedRead] = await Promise.all([
    readIssue(issueKey, readAs),
    listDecisions(),
    readVerdict(issueKey, readAs),
  ]);
  if (!issue.ok) return fail(issue.error);
  // Never overwrite a verdict we could not read: it may hold an exception or a Deep check.
  if (!storedRead.ok) return fail(storedRead.error);
  const stored = storedRead.value;

  const activeIds = new Set(decisions.filter((d) => d.status === 'Active').map((d) => d.id));
  const deepIsStale = stored?.source === 'deep' && stored.conflicts.some((c) => !activeIds.has(c.decisionId));
  const prev = stored && deepIsStale ? { ...stored, textHash: '' } : stored;

  const result = instantCheck(issue.value.text, decisions, { dismissed: prev?.dismissed });
  const likely: Conflict[] = result.likely.map((m) => ({
    decisionId: m.decision.id,
    title: m.decision.title,
    reason: likelyReason(m),
    matchedTerm: m.matchedTerm,
  }));
  const related = result.related.map((m) => ({ decisionId: m.decision.id, title: m.decision.title }));
  const next = nextInstantVerdict(prev, { textHash: hashText(issue.value.text), likely, related, now: new Date() });

  if (!sameVerdict(stored, next)) {
    let written = await writeVerdict(issueKey, next, 'app');
    if (!written.ok && readAs === 'user') written = await writeVerdict(issueKey, next, 'user');
    if (!written.ok) console.warn('checkIssue: verdict not stored', issueKey, written.error);
    await recordNewFlags(stored, next, issueKey, null, 'Instant check');
  }
  return { ok: true, check: { issue: issue.value, verdict: next, decisions } };
}

/** Stores the Rovo agent's Deep check verdict. Runs with the user's permissions. */
export async function saveDeepVerdict(
  issueKey: string,
  input: { status: unknown; conflicts?: unknown; summary?: unknown },
  accountId: string | null,
): Promise<{ ok: true; verdict: Verdict } | Failure> {
  const [issue, decisions, prevRead] = await Promise.all([
    readIssue(issueKey, 'user'),
    listDecisions(),
    readVerdict(issueKey, 'user'),
  ]);
  if (!issue.ok) return fail(`${issue.error} The user may not have access.`);
  if (!prevRead.ok) return fail(`${prevRead.error} Try again in a moment.`);
  const prev = prevRead.value;
  const active = new Set(decisions.filter((d) => d.status === 'Active').map((d) => d.id));
  const parsed = parseDeepInput(input, active);
  if (!parsed.ok) return parsed;

  const titles = new Map(decisions.map((d) => [d.id, d.title]));
  const conflicts = parsed.conflicts.map((c) => ({ ...c, title: titles.get(c.decisionId) }));
  const next = nextDeepVerdict(prev, {
    status: parsed.status,
    conflicts,
    textHash: hashText(issue.value.text),
    now: new Date(),
    by: accountId,
    summary: parsed.summary,
  });
  const written = await writeVerdict(issueKey, next, 'user');
  if (!written.ok) return fail(`${written.error} Saving a verdict needs permission to edit the work item.`);
  await recordNewFlags(prev, next, issueKey, accountId, 'Rovo deep check');
  await clearDeepRequest(issueKey).catch(() => undefined);
  const cleared = clearedByDeep(prev, next);
  if (cleared.length > 0) {
    await recordEvent(cleared, 'dismissed', { by: accountId, issueKey, note: 'Cleared by a Rovo deep check' });
  }
  return { ok: true, verdict: next };
}

/** A person accepts the conflict as a deliberate exception, with a reason. */
export async function acknowledgeIssue(
  issueKey: string,
  reason: unknown,
  accountId: string | null,
): Promise<{ ok: true; verdict: Verdict } | Failure> {
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (why.length < 3) return fail('Say why this exception is fine (at least a few words).');
  const read = await readVerdict(issueKey, 'user');
  if (!read.ok) return fail(`${read.error} Try again in a moment.`);
  const prev = read.value;
  if (!prev || prev.open !== 'yes') return fail('There is no open conflict on this work item.');
  const next = acknowledgeVerdict(prev, { by: accountId, reason: why, now: new Date() });
  const written = await writeVerdict(issueKey, next, 'user');
  if (!written.ok) return fail('You need permission to edit this work item to acknowledge the conflict.');
  await recordEvent(
    next.conflicts.map((c) => c.decisionId),
    'acknowledged',
    { by: accountId, issueKey, note: why.slice(0, 200) },
  );
  return { ok: true, verdict: next };
}

/** A person says one flagged decision does not apply to this work item. */
export async function dismissForIssue(
  issueKey: string,
  decisionId: unknown,
  accountId: string | null,
): Promise<{ ok: true; verdict: Verdict } | Failure> {
  const id = normaliseDecisionId(decisionId);
  if (!id) return fail('Pick a decision to dismiss.');
  const read = await readVerdict(issueKey, 'user');
  if (!read.ok) return fail(`${read.error} Try again in a moment.`);
  const prev = read.value;
  if (!prev || !prev.conflicts.some((c) => c.decisionId === id)) return fail(`${id} is not flagged on this work item.`);
  const next = dismissInVerdict(prev, id);
  const written = await writeVerdict(issueKey, next, 'user');
  if (!written.ok) return fail('You need permission to edit this work item to dismiss a conflict.');
  await recordEvent([id], 'dismissed', { by: accountId, issueKey });
  return { ok: true, verdict: next };
}

// ---------------------------------------------------------------------------
// Managing the register
// ---------------------------------------------------------------------------

async function supersede(oldId: string, newId: string, accountId: string | null): Promise<void> {
  const old = await getDecision(oldId);
  if (!old || old.status === 'Superseded') return;
  const at = new Date().toISOString();
  await saveDecision(
    withEvent(
      { ...old, status: 'Superseded', supersededById: newId, updatedAt: at },
      { at, type: 'superseded', by: accountId, note: `Replaced by ${newId}` },
    ),
  );
}

export async function createDecision(
  raw: Record<string, unknown>,
  options: { accountId: string | null; origin: 'human' | 'ai'; status: 'Active' | 'Proposed' },
): Promise<{ ok: true; decision: Decision } | Failure> {
  const parsed = normalizeDraft(raw);
  if (!parsed.ok) return parsed;
  const { draft } = parsed;
  const existing = await listDecisions();

  if (draft.supersedesId && !existing.some((d) => d.id === draft.supersedesId)) {
    return fail(`${draft.supersedesId} is not in the register, so it can't be superseded.`);
  }
  const duplicate = existing.find(
    (d) => (d.status === 'Active' || d.status === 'Proposed') && d.title.toLowerCase() === draft.title.toLowerCase(),
  );
  if (duplicate) return fail(`${duplicate.id} already records "${duplicate.title}" (${duplicate.status}).`);

  const now = new Date();
  const decision = await insertDecision(
    (id) => newDecision({ id, draft, status: options.status, origin: options.origin, accountId: options.accountId, now }),
    existing,
  );
  if (decision.status === 'Active' && decision.supersedesId) {
    await supersede(decision.supersedesId, decision.id, options.accountId);
  }
  return { ok: true, decision };
}

export async function updateDecision(
  id: string,
  raw: Record<string, unknown>,
  accountId: string | null,
): Promise<{ ok: true; decision: Decision } | Failure> {
  const current = await getDecision(id);
  if (!current) return fail(`${id} is not in the register.`);
  const parsed = normalizeDraft(raw);
  if (!parsed.ok) return parsed;
  const at = new Date().toISOString();
  const updated = withEvent({ ...current, ...parsed.draft, updatedAt: at }, { at, type: 'edited', by: accountId });
  await saveDecision(updated);
  return { ok: true, decision: updated };
}

export type StatusAction = 'approve' | 'revoke';

export async function changeDecisionStatus(
  id: string,
  action: StatusAction,
  accountId: string | null,
): Promise<{ ok: true; decision: Decision } | Failure> {
  const current = await getDecision(id);
  if (!current) return fail(`${id} is not in the register.`);
  const at = new Date().toISOString();

  if (action === 'approve') {
    if (current.status !== 'Proposed') return fail(`${id} is ${current.status}, not Proposed.`);
    const approved = withEvent(
      { ...current, status: 'Active', decidedOn: current.decidedOn ?? at.slice(0, 10), updatedAt: at },
      { at, type: 'approved', by: accountId },
    );
    await saveDecision(approved);
    if (approved.supersedesId) await supersede(approved.supersedesId, approved.id, accountId);
    return { ok: true, decision: approved };
  }

  if (current.status === 'Revoked') return fail(`${id} is already revoked.`);
  const revoked = withEvent({ ...current, status: 'Revoked', updatedAt: at }, { at, type: 'revoked', by: accountId });
  await saveDecision(revoked);
  return { ok: true, decision: revoked };
}

/**
 * A person proposes a change to an Active decision, usually from a work item that
 * conflicts with it. The revision waits in the review inbox as Proposed; approving it
 * supersedes the old decision.
 */
export async function proposeRevision(
  decisionId: unknown,
  input: RevisionInput,
  options: { accountId: string | null; issueKey: string | null; siteUrl: string | null },
): Promise<{ ok: true; decision: Decision } | Failure> {
  const id = normaliseDecisionId(decisionId);
  if (!id) return fail('Pick the decision to change.');
  const current = await getDecision(id);
  if (!current) return fail(`${id} is not in the register.`);
  const site = options.siteUrl && /^https:\/\/[^\s/]+\/?$/.test(options.siteUrl) ? options.siteUrl.replace(/\/$/, '') : null;
  const sourceUrl = site && options.issueKey ? `${site}/browse/${options.issueKey}` : null;
  const draft = revisionDraft(current, input, sourceUrl);
  if (!draft.ok) return draft;
  const created = await createDecision(draft.raw, { accountId: options.accountId, origin: 'human', status: 'Proposed' });
  if (!created.ok) return created;
  const latest = await getDecision(id);
  if (latest) {
    await saveDecision(
      withEvent(latest, {
        at: new Date().toISOString(),
        type: 'change-proposed',
        by: options.accountId,
        issueKey: options.issueKey ?? undefined,
        note: `${created.decision.id} proposes a change`,
      }),
    );
  }
  return created;
}

export interface RecheckSummary {
  rechecked: number;
  cleared: number;
  failed: number;
}

const RECHECK_LIMIT = 20;
const RECHECK_BATCH = 4;

/**
 * After decisions leave Active (superseded or revoked), re-runs the instant check on
 * the open conflicts that cite them, so the guardrail and the open-conflicts list
 * update without anyone opening each work item. Runs with the user's permissions.
 */
export async function recheckCiting(decisionIds: string[]): Promise<RecheckSummary> {
  const summary: RecheckSummary = { rechecked: 0, cleared: 0, failed: 0 };
  if (decisionIds.length === 0) return summary;
  const found = await searchOpenConflicts(decisionIds);
  if (!found.ok) {
    console.warn('recheckCiting: search failed', found.error);
    return summary;
  }
  const wanted = new Set(decisionIds);
  const keys = found.value.filter((row) => citesAny(row.verdict, wanted)).map((row) => row.key).slice(0, RECHECK_LIMIT);
  for (let i = 0; i < keys.length; i += RECHECK_BATCH) {
    const results = await Promise.all(
      keys.slice(i, i + RECHECK_BATCH).map((key) => checkIssue(key, 'user').catch(() => null)),
    );
    for (const result of results) {
      if (!result || !result.ok) {
        summary.failed += 1;
        continue;
      }
      summary.rechecked += 1;
      if (result.check.verdict.open !== 'yes') summary.cleared += 1;
    }
  }
  return summary;
}

export async function loadSampleData(accountId: string | null): Promise<{ ok: true; count: number } | Failure> {
  const existing = await listDecisions();
  if (existing.length > 0) {
    return fail('Sample data only loads into an empty register. Start over on the Setup tab clears it.');
  }
  const now = new Date();
  await insertSampleDecisions(SAMPLE_DECISIONS.map((s) => sampleToDecision(s, accountId, now)));
  return { ok: true, count: SAMPLE_DECISIONS.length };
}

type Removal = { ok: true; count: number; recheck: RecheckSummary };

/** Deletes decisions, then rechecks the open conflicts that cited them so no work item stays blocked. */
async function deleteDecisions(decisions: Decision[]): Promise<Removal> {
  for (const decision of decisions) {
    await Promise.all([deleteDecision(decision.id), deleteFlagMarkers(decision.id)]);
  }
  const recheck = await recheckCiting(decisions.map((d) => d.id));
  return { ok: true, count: decisions.length, recheck };
}

export async function removeSampleData(): Promise<Removal> {
  return deleteDecisions((await listDecisions()).filter((d) => d.sample));
}

/**
 * Start over: deletes every decision, for example after a trial or a demo. New decisions
 * continue the numbering. Only the sample register reuses its fixed ids (DEC-1 to DEC-10),
 * so the demo always reads the same. The resolver allows Jira admins only.
 */
export async function resetRegister(): Promise<Removal> {
  return deleteDecisions(await listDecisions());
}
