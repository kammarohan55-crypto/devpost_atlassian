// Business operations shared by the Rovo actions, the MCP tools, the UI resolvers
// and the issue trigger. Every function returns { ok: false, error } instead of
// throwing, so callers can show the message to a person or an agent.

import { createHash } from 'node:crypto';
import type { Conflict, Decision, DecisionEventType, Verdict } from '../shared/types';
import { instantCheck, likelyReason } from '../shared/matcher';
import { mentionJql } from '../shared/jql';
import type { RecheckSummary } from '../shared/recheck';
import { decisionNumber, hashText } from '../shared/text';
import {
  acknowledgeVerdict,
  citesAny,
  clearedByDeep,
  decisionFingerprint,
  deepVerdictStale,
  dismissInVerdict,
  nextDeepVerdict,
  nextInstantVerdict,
  normaliseDecisionId,
  parseDeepInput,
  sameVerdict,
} from '../shared/verdict';
import { newDecision, sampleToDecision, withEvent } from '../shared/decisionFactory';
import { normalizeDraft } from '../shared/decisionInput';
import { parseAgentException } from '../shared/activity';
import { revisionDraft, type RevisionInput } from '../shared/revision';
import { SAMPLE_DECISIONS } from '../shared/sampleData';
import { visibleDecisions } from './visibility';
import {
  addFlags,
  hasFlag,
  withDecisionWrite,
  clearDeepRequest,
  deleteDecision,
  deleteFlagMarkers,
  getDecision,
  insertDecision,
  insertSampleDecisions,
  listDecisions,
  saveDecision,
} from './store';
import {
  readIssue,
  readVerdict,
  searchIssueKeys,
  searchOpenConflicts,
  writeVerdict,
  type Actor,
  type IssueText,
} from './jira';

export type { RecheckSummary } from '../shared/recheck';

export type Failure = { ok: false; error: string };
const fail = (error: string): Failure => ({ ok: false, error });
type SavedVerdict = { ok: true; verdict: Verdict; warning?: string } | Failure;

// Jira and Forge storage cannot share one transaction. Never ask the user to
// repeat a successful Jira save because the secondary activity write failed.
async function updateActivity(write: () => Promise<void>): Promise<string | undefined> {
  try {
    await write();
  } catch {
    console.warn('Could not update decision activity after saving the Jira verdict.');
    return 'Jira saved the check, but decision activity may be incomplete.';
  }
}

// ---------------------------------------------------------------------------
// Decision health: counters and a short history on each decision
// ---------------------------------------------------------------------------

async function recordEvent(
  decisionIds: string[],
  type: Extract<DecisionEventType, 'acknowledged' | 'dismissed'>,
  event: { by: string | null; issueKey: string; note?: string },
): Promise<void> {
  const at = new Date().toISOString();
  for (const id of decisionIds) {
    await withDecisionWrite(id, async () => {
      const decision = await getDecision(id);
      if (!decision) return;
      const stats = { ...decision.stats, [type]: decision.stats[type] + 1 };
      await saveDecision(withEvent({ ...decision, stats }, { at, type, ...event }));
    });
  }
}

/** Retry missing markers even if Jira already saved the verdict on a previous attempt. */
async function unrecordedFlags(next: Verdict, issueKey: string): Promise<string[]> {
  const ids = next.conflicts.map((c) => c.decisionId);
  const seen = await Promise.all(ids.map((id) => hasFlag(id, issueKey)));
  return ids.filter((_, i) => !seen[i]);
}

async function recordFlagBatch(flags: Array<{ decisionId: string; issueKey: string }>): Promise<void> {
  const byDecision = new Map<string, string[]>();
  for (const { decisionId, issueKey } of flags) {
    byDecision.set(decisionId, [...(byDecision.get(decisionId) ?? []), issueKey]);
  }
  await Promise.all([...byDecision].map(([id, keys]) => addFlags(id, keys, null, 'Instant check')));
}

// ---------------------------------------------------------------------------
// Checking work items
// ---------------------------------------------------------------------------

export interface IssueCheck {
  issue: IssueText;
  verdict: Verdict;
  decisions: Decision[];
  samplesExcluded: boolean;
}

function applicableDecisions(issue: IssueText, register: Decision[]): Decision[] {
  return issue.sample ? register : register.filter((d) => !d.sample);
}

/**
 * Runs the instant (keyword) check on a work item and stores the verdict when its
 * meaning changed. A Deep check result is kept while the text is unchanged, every
 * decision it cites is still Active, and no newer decision matches the work item.
 * With `deferFlags`, the caller records the new flags (see recordFlagBatch).
 */
export async function checkIssue(
  issueKey: string,
  readAs: Actor,
  options: { deferFlags?: boolean } = {},
): Promise<{ ok: true; check: IssueCheck; newFlags: string[]; warning?: string } | Failure> {
  const [issue, register, storedRead] = await Promise.all([
    readIssue(issueKey, readAs),
    listDecisions(),
    readVerdict(issueKey, readAs),
  ]);
  if (!issue.ok) return fail(issue.error);
  // Never overwrite a verdict we could not read: it may hold an exception or a Deep check.
  if (!storedRead.ok) return fail(storedRead.error);
  const stored = storedRead.value;
  const decisions = applicableDecisions(issue.value, register);

  const result = instantCheck(issue.value.text, decisions, { dismissed: stored?.dismissed });
  const likelyIds = result.likely.map((m) => m.decision.id);
  const prev = stored && deepVerdictStale(stored, decisions, likelyIds) ? { ...stored, textHash: '' } : stored;
  const likely: Conflict[] = result.likely.map((m) => ({
    decisionId: m.decision.id,
    title: m.decision.title,
    reason: likelyReason(m),
    matchedTerm: m.matchedTerm,
  }));
  const related = result.related.map((m) => ({ decisionId: m.decision.id, title: m.decision.title }));
  const next = nextInstantVerdict(prev, { textHash: hashText(issue.value.text), likely, related, now: new Date() });

  const unchanged = sameVerdict(stored, next);
  if (!unchanged) {
    let written = await writeVerdict(issueKey, next, 'app');
    if (!written.ok && readAs === 'user') written = await writeVerdict(issueKey, next, 'user');
    if (!written.ok) return fail(`${written.error} The workflow still uses the last saved check. Try again.`);
  }
  let newFlags: string[] = [];
  const warning = await updateActivity(async () => {
    newFlags = await unrecordedFlags(next, issueKey);
    if (!options.deferFlags) await recordFlagBatch(newFlags.map((decisionId) => ({ decisionId, issueKey })));
  });
  const verdict = stored && unchanged ? stored : next;
  return { ok: true, check: { issue: issue.value, verdict, decisions, samplesExcluded: decisions.length < register.length }, newFlags, warning };
}

// A version reference, never an authorization credential. Recompute against fresh reads
// on confirmation. Concurrent checks can coexist without sharing a "latest" review slot.
export function reviewIdFor({ issue, decisions, verdict }: Pick<IssueCheck, 'issue' | 'decisions' | 'verdict'>, accountId: string): string {
  const policies = decisions.filter((d) => d.status === 'Active').map((d) => [
    d.id, d.title, d.statement, d.rationale, d.rejectedAlternatives, d.watchTerms, d.tags,
  ]);
  const snapshot = [
    accountId, issue.key, issue.summary, issue.description, issue.labels, policies,
    verdict.source === 'deep' ? verdict.checkedAt : null,
    verdict.source, verdict.status, verdict.dismissed, verdict.acknowledged, verdict.acknowledgedAt,
    verdict.conflicts.map((c) => c.decisionId),
  ];
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex').slice(0, 16);
}

/** Stores the Rovo agent's Deep check verdict. Runs with the user's permissions. */
export async function saveDeepVerdict(
  issueKey: string,
  input: { reviewId: unknown; status: unknown; conflicts?: unknown; summary?: unknown },
  accountId: string | null,
): Promise<SavedVerdict> {
  const [issue, register, prevRead] = await Promise.all([
    readIssue(issueKey, 'user'),
    listDecisions(),
    readVerdict(issueKey, 'user'),
  ]);
  if (!issue.ok) return fail(`${issue.error} The user may not have access.`);
  if (!prevRead.ok) return fail(`${prevRead.error} Try again in a moment.`);
  const prev = prevRead.value;
  const decisions = applicableDecisions(issue.value, register);
  if (!accountId || !prev || input.reviewId !== reviewIdFor({ issue: issue.value, decisions, verdict: prev }, accountId)) {
    return fail('Review missing or out of date. Run check-change again, review the latest work item and decisions, then confirm a new verdict.');
  }
  const active = new Set(decisions.filter((d) => d.status === 'Active').map((d) => d.id));
  const parsed = parseDeepInput(input, active);
  if (!parsed.ok) return parsed;

  const titles = new Map(decisions.map((d) => [d.id, d.title]));
  const conflicts = parsed.conflicts.map((c) => ({ ...c, title: titles.get(c.decisionId) }));
  // Remember what each candidate decision ruled out when Rovo judged it, so a later edit
  // that leaves that unchanged (a new owner, a clearer rationale) keeps this verdict.
  const candidates = instantCheck(issue.value.text, decisions);
  const judgedIds = new Set([...candidates.likely, ...candidates.related].map((m) => m.decision.id));
  for (const c of conflicts) judgedIds.add(c.decisionId);
  const judged = Object.fromEntries(
    decisions.filter((d) => d.status === 'Active' && judgedIds.has(d.id)).map((d) => [d.id, decisionFingerprint(d)]),
  );
  const next = nextDeepVerdict(prev, {
    status: parsed.status,
    conflicts,
    textHash: hashText(issue.value.text),
    now: new Date(),
    by: accountId,
    summary: parsed.summary,
    judged,
  });
  const written = await writeVerdict(issueKey, next, 'user');
  if (!written.ok) return fail(`${written.error} Saving a verdict needs permission to edit the work item.`);
  await clearDeepRequest(issueKey).catch(() => undefined);
  const warning = await updateActivity(async () => {
    const flags = await unrecordedFlags(next, issueKey);
    await Promise.all(flags.map((id) => addFlags(id, [issueKey], accountId, 'Rovo deep check')));
    const cleared = clearedByDeep(prev, next);
    await recordEvent(cleared, 'dismissed', { by: accountId, issueKey, note: 'Cleared by a Rovo deep check' });
  });
  return { ok: true, verdict: next, warning };
}

/** A person accepts the conflict as a deliberate exception, with a reason. */
export async function acknowledgeIssue(
  issueKey: string,
  reason: unknown,
  accountId: string | null,
): Promise<SavedVerdict> {
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (why.length < 3) return fail('Say why this exception is fine (at least a few words).');
  const read = await readVerdict(issueKey, 'user');
  if (!read.ok) return fail(`${read.error} Try again in a moment.`);
  const prev = read.value;
  if (!prev || prev.open !== 'yes') return fail('There is no open conflict on this work item.');
  const next = acknowledgeVerdict(prev, { by: accountId, reason: why, now: new Date() });
  const written = await writeVerdict(issueKey, next, 'user');
  if (!written.ok) return fail('You need permission to edit this work item to acknowledge the conflict.');
  const warning = await updateActivity(() => recordEvent(
    next.conflicts.map((c) => c.decisionId),
    'acknowledged',
    { by: accountId, issueKey, note: why.slice(0, 200) },
  ));
  return { ok: true, verdict: next, warning };
}

/** A person says one flagged decision does not apply to this work item. */
export async function dismissForIssue(
  issueKey: string,
  decisionId: unknown,
  accountId: string | null,
): Promise<SavedVerdict> {
  const id = normaliseDecisionId(decisionId);
  if (!id) return fail('Pick a decision to dismiss.');
  const read = await readVerdict(issueKey, 'user');
  if (!read.ok) return fail(`${read.error} Try again in a moment.`);
  const prev = read.value;
  if (!prev || !prev.conflicts.some((c) => c.decisionId === id)) return fail(`${id} is not flagged on this work item.`);
  const next = dismissInVerdict(prev, id);
  const written = await writeVerdict(issueKey, next, 'user');
  if (!written.ok) return fail('You need permission to edit this work item to dismiss a conflict.');
  const warning = await updateActivity(() => recordEvent([id], 'dismissed', { by: accountId, issueKey }));
  return { ok: true, verdict: next, warning };
}

/**
 * A person goes ahead with a change that contradicts a decision, through an AI agent (a
 * coding agent over MCP, or Rovo chat). The exception is logged on the decision with who
 * and why, and counts in its health, so the team sees when a decision keeps being overridden.
 */
export async function recordAgentException(
  raw: Record<string, unknown>,
  accountId: string | null,
): Promise<{ ok: true; decision: Decision } | Failure> {
  const parsed = parseAgentException(raw);
  if (!parsed.ok) return parsed;
  return withDecisionWrite(parsed.decisionId, async () => {
    const decision = await getDecision(parsed.decisionId);
    if (!decision) return fail(`${parsed.decisionId} is not in the decision register.`);
    if (decision.status !== 'Active') {
      return fail(`${decision.id} is ${decision.status}, so it guards nothing and needs no exception.`);
    }
    const updated = withEvent(
      { ...decision, stats: { ...decision.stats, acknowledged: decision.stats.acknowledged + 1 } },
      {
        at: new Date().toISOString(),
        type: 'agent-exception',
        by: accountId,
        issueKey: parsed.workItemKey ?? undefined,
        note: parsed.note,
      },
    );
    await saveDecision(updated);
    return { ok: true, decision: updated };
  });
}

// ---------------------------------------------------------------------------
// Managing the register
// ---------------------------------------------------------------------------

async function supersede(oldId: string, newId: string, accountId: string | null): Promise<void> {
  return withDecisionWrite(oldId, async () => {
    const old = await getDecision(oldId);
    if (!old || old.status === 'Superseded') return;
    const at = new Date().toISOString();
    await saveDecision(
      withEvent(
        { ...old, status: 'Superseded', supersededById: newId, updatedAt: at },
        { at, type: 'superseded', by: accountId, note: `Replaced by ${newId}` },
      ),
    );
  });
}

export async function createDecision(
  raw: Record<string, unknown>,
  options: { accountId: string | null; origin: 'human' | 'ai'; status: 'Active' | 'Proposed' },
): Promise<{ ok: true; decision: Decision } | Failure> {
  const parsed = normalizeDraft(raw);
  if (!parsed.ok) return parsed;
  const { draft } = parsed;
  const existing = await listDecisions();

  const predecessor = existing.find((d) => d.id === draft.supersedesId);
  if (draft.supersedesId && !predecessor) {
    return fail(`${draft.supersedesId} is not in the register, so it can't be superseded.`);
  }
  const duplicate = existing.find(
    (d) => (d.status === 'Active' || d.status === 'Proposed') && d.title.toLowerCase() === draft.title.toLowerCase(),
  );
  if (duplicate) return fail(`${duplicate.id} already records "${duplicate.title}" (${duplicate.status}).`);

  const now = new Date();
  const decision = await insertDecision(
    (id) => newDecision({ id, draft, status: options.status, origin: options.origin, accountId: options.accountId, now, sample: predecessor?.sample }),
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
  siteUrl?: string | null,
): Promise<{ ok: true; decision: Decision } | Failure> {
  return withDecisionWrite(id, async () => {
    const current = await getDecision(id);
    if (!current) return fail(`${id} is not in the register.`);
    // The replacement link is set at creation. An inbox edit must keep the same predecessor.
    const parsed = normalizeDraft({ ...raw, supersedesId: current.supersedesId });
    if (!parsed.ok) return parsed;
    if (current.sourceUrls.length) {
      const [visible] = await visibleDecisions([current], siteUrl);
      if (visible.sourcesRestricted) parsed.draft.sourceUrls = current.sourceUrls;
    }
    const at = new Date().toISOString();
    const updated = withEvent({ ...current, ...parsed.draft, updatedAt: at }, { at, type: 'edited', by: accountId });
    await saveDecision(updated);
    return { ok: true, decision: updated };
  });
}

export type StatusAction = 'approve' | 'revoke';

export async function changeDecisionStatus(
  id: string,
  action: StatusAction,
  accountId: string | null,
): Promise<{ ok: true; decision: Decision } | Failure> {
  return withDecisionWrite(id, async () => {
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
  });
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
  await withDecisionWrite(id, async () => {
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
  });
  return created;
}

const RECHECK_LIMIT = 20;
const RECHECK_BATCH = 4;

/**
 * Recheck one bounded page of work, prioritizing existing blocks over new mentions.
 * - `citing`: decisions that left Active or changed. Their open conflicts are rechecked
 *   and may clear.
 * - `mentioning`: decisions that became Active or changed. Open work items whose text
 *   names one of their rejected alternatives or watch terms are checked, so work that
 *   already contradicts a new decision is flagged at once.
 * Runs with the user's permissions, on at most RECHECK_LIMIT work items.
 */
export async function recheckWorkItems(change: { citing?: string[]; mentioning?: Decision[]; token?: string }): Promise<RecheckSummary> {
  const summary: RecheckSummary = { rechecked: 0, cleared: 0, flagged: 0, flaggedIds: [], failed: 0 };
  const citingIds = new Set(change.citing ?? []);
  const activated = (change.mentioning ?? []).filter((d) => d.status === 'Active');
  const activatedIds = new Set(activated.map((d) => d.id));
  const jql = mentionJql(activated);
  // A cursor belongs to one query only. Finish existing conflicts before paging
  // through mentions. Reconstruct JQL on the server for every user-initiated batch.
  const mentioning = [...activatedIds];
  const citingKeys: string[] = [];
  if (citingIds.size) {
    const citing = [...citingIds];
    const page = await searchOpenConflicts(citing, RECHECK_LIMIT, change.token).catch(() => null);
    if (!page?.ok) {
      return { ...summary, searchFailed: true, next: { citing, mentioning, token: change.token } };
    }
    citingKeys.push(...page.value.filter((row) => citesAny(row.verdict, citingIds)).map((row) => row.key));
    if (page.nextPageToken) summary.next = { citing, mentioning, token: page.nextPageToken };
  }
  const citingSet = new Set(citingKeys);
  const keys = [...citingSet];
  if (jql && !summary.next) {
    const token = citingIds.size ? undefined : change.token;
    const remaining = RECHECK_LIMIT - keys.length;
    if (remaining > 0) {
      const page = await searchIssueKeys(jql, remaining, token).catch(() => null);
      if (!page?.ok) {
        summary.searchFailed = true;
        summary.next = { citing: [], mentioning, token };
      } else {
        keys.push(...page.value.filter((key) => !citingSet.has(key)));
        if (page.nextPageToken) summary.next = { citing: [], mentioning, token: page.nextPageToken };
      }
    } else summary.next = { citing: [], mentioning };
  }

  const flags: Array<{ decisionId: string; issueKey: string }> = [];
  const flaggedIds = new Set<string>();
  for (let i = 0; i < keys.length; i += RECHECK_BATCH) {
    const batch = keys.slice(i, i + RECHECK_BATCH);
    const results = await Promise.all(batch.map((key) => checkIssue(key, 'user', { deferFlags: true }).catch(() => null)));
    results.forEach((result, j) => {
      const key = batch[j];
      if (!result || !result.ok) {
        summary.failed += 1;
        return;
      }
      if (result.warning) summary.activityIncomplete = true;
      flags.push(...result.newFlags.map((decisionId) => ({ decisionId, issueKey: key })));
      const verdict = result.check.verdict;
      if (citingSet.has(key)) {
        summary.rechecked += 1;
        if (verdict.open !== 'yes') summary.cleared += 1;
        return;
      }
      const against = verdict.open === 'yes' ? verdict.conflicts.filter((c) => activatedIds.has(c.decisionId)) : [];
      if (against.length > 0) {
        summary.flagged += 1;
        for (const c of against) flaggedIds.add(c.decisionId);
      }
    });
  }
  if (await updateActivity(() => recordFlagBatch(flags))) summary.activityIncomplete = true;
  summary.flaggedIds = [...flaggedIds].sort((a, b) => decisionNumber(a) - decisionNumber(b));
  return summary;
}

/**
 * Load the sample without scanning existing work. Only explicitly marked work items
 * use sample decisions. Free-text plan checks can still demonstrate the sample.
 */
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

/** Remove decisions and return the first batch of visible conflicts, with a continuation if needed. */
async function deleteDecisions(decisions: Decision[]): Promise<Removal> {
  for (const decision of decisions) {
    await withDecisionWrite(decision.id, async () => {
      await Promise.all([deleteDecision(decision.id), deleteFlagMarkers(decision.id)]);
    });
  }
  const recheck = await recheckWorkItems({ citing: decisions.map((d) => d.id) });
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
