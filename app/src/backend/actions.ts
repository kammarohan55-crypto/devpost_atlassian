// Handlers for the Rovo actions. The same actions are exposed as MCP tools
// (rovo:mcp), so coding agents such as Claude Code get exactly the same answers.
//
// Security: inputs are written by an LLM, so they are never trusted for
// authorisation. Work item keys from the Rovo context win over inputs, every
// Jira call runs asUser(), and the acting person comes from the invocation context.

import api, { route } from '@forge/api';
import type { Decision } from '../shared/types';
import { instantCheck, likelyReason } from '../shared/matcher';
import { normaliseDecisionId, resolveIssueKey } from '../shared/verdict';
import { searchDecisions } from '../shared/matcher';
import { toSummary } from '../shared/decisionFactory';
import { adfToText } from '../shared/adf';
import { listDecisions, getDecision } from './store';
import { visibleDecisions } from './visibility';
import { EXCEPTIONS_TO_REVISIT } from '../shared/health';
import { checkIssue, createDecision, recordAgentException, reviewIdFor, saveDeepVerdict } from './service';

interface ActionPayload {
  [input: string]: unknown;
  context?: {
    cloudId?: string;
    moduleKey?: string;
    jira?: { issueKey?: unknown; issueId?: unknown; projectKey?: unknown };
  };
}

// The acting person comes only from the invocation context the platform sets, never from
// the payload, whose inputs an LLM writes.
function accountIdFrom(context: unknown): string | null {
  const c = context as { principal?: { accountId?: unknown }; accountId?: unknown } | undefined;
  const candidates = [c?.principal?.accountId, c?.accountId];
  const found = candidates.find((v) => typeof v === 'string' && v.length > 0);
  return typeof found === 'string' ? found : null;
}

function issueKeyFrom(payload: ActionPayload): string | null {
  return resolveIssueKey(payload.issueKey, payload.context?.jira?.issueKey);
}

const EMPTY_REGISTER_NOTE =
  'The decision register is empty. A Jira admin can add decisions or load sample data in Jira: Apps > Precedent > Setup.';

/** GET `search-decisions`: keyword search over the register (any status). */
export async function searchDecisionsAction(payload: ActionPayload) {
  const query = typeof payload.query === 'string' ? payload.query.slice(0, 500) : '';
  const decisions = await listDecisions();
  if (decisions.length === 0) return { query, count: 0, decisions: [], note: EMPTY_REGISTER_NOTE };
  const hits = searchDecisions(query, decisions, 6);
  return {
    query,
    count: hits.length,
    decisions: hits.map(toSummary),
    note: hits.length === 0 ? 'No recorded decision matches this topic.' : 'Superseded and Revoked decisions are history only.',
  };
}

const ISSUE_GUIDANCE =
  'Label each likely conflict and related decision CONFLICTS, RELATED or UNRELATED, and scan otherActiveDecisions for ' +
  'conflicts the keyword check cannot see. A keyword hit is not proof: removing or migrating away from a rejected option ' +
  'agrees with the decision. Then call save-verdict once with the issue key and this exact reviewId.';

function changeGuidance(verdict: string): string {
  if (verdict === 'LIKELY_CONFLICT') {
    return (
      'STOP: this change likely contradicts a team decision. Do not write code for it yet. Tell the user which decision ' +
      '(id and title) it contradicts and why the team decided it (rationale). Continue only if the user explicitly accepts ' +
      'the exception: then call record-exception with the decision id, the change and the user\'s reason before writing code. ' +
      'If the decision itself should change, offer to call propose-decision with supersedesId set to that id.'
    );
  }
  if (verdict === 'RELATED') {
    return (
      'No rejected option is named, but these decisions cover the same topic. Make sure the change follows them, and check ' +
      'otherActiveDecisions for a conflict the keyword check cannot see. If one applies, tell the user before writing code.'
    );
  }
  return 'No decision mentions this change. Skim otherActiveDecisions; if one clearly applies, follow it. Otherwise proceed.';
}

function checkResponse(text: string, decisions: Decision[], dismissed: string[], mode: 'issue' | 'change') {
  const result = instantCheck(text, decisions, { dismissed, relatedLimit: 5 });
  const shown = new Set([...result.likely.map((m) => m.decision.id), ...result.related.map((m) => m.decision.id)]);
  const active = decisions.filter((d) => d.status === 'Active');
  const verdict = result.likely.length > 0 ? 'LIKELY_CONFLICT' : result.related.length > 0 ? 'RELATED' : 'NO_MATCH';
  return {
    verdict,
    likelyConflicts: result.likely.map((m) => ({
      ...toSummary(m.decision),
      matchedTerm: m.matchedTerm,
      reason: likelyReason(m),
    })),
    relatedDecisions: result.related.map((m) => toSummary(m.decision)),
    otherActiveDecisions: active
      .filter((d) => !shown.has(d.id))
      .slice(0, 12)
      .map((d) => ({ id: d.id, title: d.title, statement: d.statement, rejectedAlternatives: d.rejectedAlternatives })),
    activeDecisionCount: active.length,
    guidance: mode === 'issue' ? ISSUE_GUIDANCE : changeGuidance(verdict),
  };
}

/** GET `check-change`: checks a Jira work item or a free-text description of a planned change. */
export async function checkChangeAction(payload: ActionPayload, context: unknown) {
  const issueKey = issueKeyFrom(payload);
  const change = typeof payload.changeDescription === 'string' ? payload.changeDescription.trim().slice(0, 4000) : '';

  if (issueKey) {
    const checked = await checkIssue(issueKey, 'user');
    if (!checked.ok) return { error: checked.error };
    const actor = accountIdFrom(context);
    const { issue, verdict, decisions } = checked.check;
    if (decisions.length === 0) {
      return { issueKey, error: checked.check.samplesExcluded ? 'Sample decisions apply only to sample work items.' : EMPTY_REGISTER_NOTE };
    }
    return {
      issueKey,
      reviewId: actor ? reviewIdFor(checked.check, actor) : null,
      summary: issue.summary,
      description: issue.description,
      labels: issue.labels,
      storedVerdict: { status: verdict.status, source: verdict.source, acknowledged: verdict.acknowledged },
      ...checkResponse(issue.text, decisions, verdict.dismissed, 'issue'),
    };
  }

  if (change.length >= 3) {
    const decisions = await listDecisions();
    if (decisions.length === 0) return { changeDescription: change, verdict: 'NO_MATCH', note: EMPTY_REGISTER_NOTE };
    return { changeDescription: change, ...checkResponse(change, decisions, [], 'change') };
  }

  return { error: 'Give changeDescription (what you are about to change) or a Jira issue key such as ACME-12.' };
}

/** GET `get-decision`: one decision with its rationale, history and health. */
export async function getDecisionAction(payload: ActionPayload) {
  const id = normaliseDecisionId(payload.decisionId);
  if (!id) return { error: 'decisionId must look like DEC-7.' };
  const record = await getDecision(id);
  if (!record) return { error: `${id} is not in the decision register.` };
  const [decision] = await visibleDecisions([record]);
  return {
    ...toSummary(decision),
    watchTerms: decision.watchTerms,
    tags: decision.tags,
    reviewBy: decision.reviewBy,
    sourceUrls: decision.sourceUrls,
    health: {
      timesFlagged: decision.stats.flagged,
      exceptionsGranted: decision.stats.acknowledged,
      falseAlarms: decision.stats.dismissed,
    },
    recentHistory: decision.history.slice(0, 5),
  };
}

/** CREATE `propose-decision`: adds a decision as Proposed. A person approves it in Jira. */
export async function proposeDecisionAction(payload: ActionPayload, context: unknown) {
  const created = await createDecision(payload, {
    accountId: accountIdFrom(context),
    origin: 'ai',
    status: 'Proposed',
  });
  if (!created.ok) return { proposed: false, error: created.error };
  const d = created.decision;
  return {
    proposed: true,
    id: d.id,
    title: d.title,
    status: d.status,
    supersedesId: d.supersedesId,
    message: `${d.id} is waiting in Jira: Apps > Precedent > Review inbox. It guards nothing until a person approves it.`,
  };
}

/**
 * CREATE `record-exception`: the user chose to go ahead with a change that contradicts a
 * decision. Logs it on the decision (who, what, why) so the override is visible in Jira.
 */
export async function recordExceptionAction(payload: ActionPayload, context: unknown) {
  const result = await recordAgentException(
    { decisionId: payload.decisionId, change: payload.change, reason: payload.reason, workItemKey: payload.workItemKey },
    accountIdFrom(context),
  );
  if (!result.ok) return { recorded: false, error: result.error };
  const d = result.decision;
  const count = d.stats.acknowledged;
  const revisit =
    count >= EXCEPTIONS_TO_REVISIT
      ? ` ${d.id} now has ${count} exceptions, so Precedent asks the team whether it is still the right call.`
      : '';
  return {
    recorded: true,
    decisionId: d.id,
    title: d.title,
    exceptionsGranted: count,
    message: `Logged on ${d.id} with who and why. The team sees it in Jira: Apps > Precedent.${revisit}`,
    guidance: `Go ahead with the change. Mention "Exception to ${d.id}" and the reason in the commit message or pull request, so reviewers see it.`,
  };
}

/** UPDATE `save-verdict`: stores the agent's Deep check verdict on the work item. */
export async function saveVerdictAction(payload: ActionPayload, context: unknown) {
  const issueKey = issueKeyFrom(payload);
  if (!issueKey) return { saved: false, error: 'No valid issue key. Ask the user which work item this verdict is for.' };
  const saved = await saveDeepVerdict(
    issueKey,
    { reviewId: payload.reviewId, status: payload.status, conflicts: payload.conflicts, summary: payload.summary },
    accountIdFrom(context),
  );
  if (!saved.ok) return { saved: false, error: saved.error };
  console.log(`save-verdict stored ${saved.verdict.status} on ${issueKey}`);
  return {
    saved: true,
    issueKey,
    status: saved.verdict.status,
    conflicts: saved.verdict.conflicts,
    warning: saved.warning,
    note: 'The Precedent panel on the work item now shows this verdict.',
  };
}

/** GET `read-work-item`: summary, description and recent comments, to record a decision from a discussion. */
export async function readWorkItemAction(payload: ActionPayload) {
  const issueKey = issueKeyFrom(payload);
  if (!issueKey) return { error: 'No valid issue key. Ask the user which work item to read.' };
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,comment`, {
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) return { error: `Could not read ${issueKey} (HTTP ${res.status}). The user may not have access.` };
  const issue = await res.json();
  const comments: any[] = Array.isArray(issue?.fields?.comment?.comments) ? issue.fields.comment.comments : [];
  return {
    issueKey,
    summary: String(issue?.fields?.summary ?? ''),
    description: adfToText(issue?.fields?.description).slice(0, 4000),
    comments: comments.slice(-15).map((c) => ({
      author: String(c?.author?.displayName ?? ''),
      created: String(c?.created ?? ''),
      text: adfToText(c?.body).slice(0, 1500),
    })),
  };
}
