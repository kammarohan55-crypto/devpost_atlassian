// Resolver functions for the UI Kit screens (issue panel and register page).
// The acting user and the work item come from the invocation context, never
// from the payload, so a crafted request can't act on another work item.

import Resolver from '@forge/resolver';
import type { Decision } from '../shared/types';
import { MCP_URL } from '../shared/types';
import { SAMPLE_ISSUES } from '../shared/sampleData';
import { normaliseDecisionId } from '../shared/verdict';
import { getDeepRequest, listDecisions, markDeepRequest } from './store';
import { visibleDecisions } from './visibility';
import { createIssue, isJiraAdmin, listProjects, readVerdict, searchOpenConflicts } from './jira';
import {
  acknowledgeIssue,
  changeDecisionStatus,
  checkIssue,
  createDecision,
  dismissForIssue,
  loadSampleData,
  proposeRevision,
  recheckWorkItems,
  removeSampleData,
  resetRegister,
  updateDecision,
  type StatusAction,
} from './service';

type Ctx = { accountId?: string; siteUrl?: string; extension?: { issue?: { key?: string } } };

const resolver = new Resolver();
const accountOf = (context: unknown) => (context as Ctx)?.accountId ?? null;
const issueKeyOf = (context: unknown) => (context as Ctx)?.extension?.issue?.key ?? null;
const siteUrlOf = (context: unknown) => (context as Ctx)?.siteUrl ?? null;
const NOT_ON_ISSUE = { ok: false, error: 'Open Precedent from a work item.' };
const ADMIN_ONLY = { ok: false, error: 'Only Jira admins can change sample data.' };
const ADMIN_ONLY_RESET = { ok: false, error: 'Only Jira admins can start over.' };

const panelView = (d: Decision) => ({
  id: d.id,
  title: d.title,
  statement: d.statement,
  rationale: d.rationale,
  rejectedAlternatives: d.rejectedAlternatives,
  watchTerms: d.watchTerms,
  status: d.status,
  ownerAccountId: d.ownerAccountId,
  decidedOn: d.decidedOn,
});

resolver.define('getIssueStatus', async ({ context }) => {
  const issueKey = issueKeyOf(context);
  if (!issueKey) return NOT_ON_ISSUE;
  const [checked, deepRequestedAt] = await Promise.all([checkIssue(issueKey, 'user'), getDeepRequest(issueKey)]);
  if (!checked.ok) return checked;
  const { verdict, decisions } = checked.check;
  const wanted = new Set([...[...verdict.conflicts, ...verdict.related].map((c) => c.decisionId), ...verdict.dismissed]);
  return {
    ok: true,
    issueKey,
    verdict,
    decisions: decisions.filter((d) => wanted.has(d.id)).map(panelView),
    activeCount: decisions.filter((d) => d.status === 'Active').length,
    registerSize: decisions.length,
    samplesExcluded: checked.check.samplesExcluded,
    warning: checked.warning,
    deepRequestedAt,
  };
});

// The panel records that someone started a Deep check, so it can keep waiting after a reload.
resolver.define('requestDeepCheck', async ({ context }) => {
  const issueKey = issueKeyOf(context);
  if (!issueKey) return NOT_ON_ISSUE;
  await markDeepRequest(issueKey, new Date().toISOString());
  return { ok: true };
});

// Cheap poll while a Deep check runs: reads only the stored verdict's timestamp.
resolver.define('getVerdictStamp', async ({ context }) => {
  const issueKey = issueKeyOf(context);
  if (!issueKey) return NOT_ON_ISSUE;
  const read = await readVerdict(issueKey, 'user');
  if (!read.ok) return read;
  return { ok: true, source: read.value?.source ?? null, checkedAt: read.value?.checkedAt ?? null };
});

resolver.define('acknowledge', async ({ payload, context }) => {
  const issueKey = issueKeyOf(context);
  return issueKey ? acknowledgeIssue(issueKey, payload?.reason, accountOf(context)) : NOT_ON_ISSUE;
});

resolver.define('dismiss', async ({ payload, context }) => {
  const issueKey = issueKeyOf(context);
  return issueKey ? dismissForIssue(issueKey, payload?.decisionId, accountOf(context)) : NOT_ON_ISSUE;
});

resolver.define('proposeChange', async ({ payload, context }) => {
  const result = await proposeRevision(
    payload?.decisionId,
    {
      statement: payload?.statement,
      rationale: payload?.rationale,
      rejectedAlternatives: payload?.rejectedAlternatives,
      watchTerms: payload?.watchTerms,
    },
    { accountId: accountOf(context), issueKey: issueKeyOf(context), siteUrl: siteUrlOf(context) },
  );
  return result.ok ? { ok: true, id: result.decision.id, supersedesId: result.decision.supersedesId } : result;
});

resolver.define('listDecisions', async ({ context }) => ({
  ok: true, decisions: await visibleDecisions(await listDecisions(), siteUrlOf(context)),
}));

// Mutation responses only need the saved ID and predecessor. Never echo the raw history.
const receipt = ({ id, supersedesId }: Decision) => ({ id, supersedesId });

resolver.define('saveDecision', async ({ payload, context }) => {
  const fields = (payload?.fields ?? {}) as Record<string, unknown>;
  const id = normaliseDecisionId(payload?.id);
  if (id) {
    // Edited terms can clear work items this decision flagged, or flag work that names a new term.
    const updated = await updateDecision(id, fields, accountOf(context), siteUrlOf(context));
    if (!updated.ok) return updated;
    const recheck = await recheckWorkItems({ citing: [id], mentioning: [updated.decision] });
    return { ok: true, decision: receipt(updated.decision), recheck: { ...recheck, decisionIds: [id] } };
  }
  const created = await createDecision(fields, { accountId: accountOf(context), origin: 'human', status: 'Active' });
  if (!created.ok) return created;
  // Existing open work may already contradict the new decision; a superseded one stops guarding.
  const retired = created.decision.supersedesId ? [created.decision.supersedesId] : [];
  const recheck = await recheckWorkItems({ citing: retired, mentioning: [created.decision] });
  return { ok: true, decision: receipt(created.decision), recheck: { ...recheck, decisionIds: retired } };
});

resolver.define('changeStatus', async ({ payload, context }) => {
  const id = normaliseDecisionId(payload?.id);
  const action = payload?.action === 'approve' || payload?.action === 'revoke' ? (payload.action as StatusAction) : null;
  if (!id || !action) return { ok: false, error: 'Pick a decision and an action.' };
  const result = await changeDecisionStatus(id, action, accountOf(context));
  if (!result.ok) return result;
  // An approved decision starts guarding open work now; one that left Active releases its conflicts.
  const retired = action === 'approve' ? (result.decision.supersedesId ? [result.decision.supersedesId] : []) : [id];
  const mentioning = action === 'approve' ? [result.decision] : [];
  const recheck = await recheckWorkItems({ citing: retired, mentioning });
  return { ok: true, decision: receipt(result.decision), recheck: { ...recheck, decisionIds: retired } };
});

resolver.define('getSetup', async () => {
  const [isAdmin, projects, decisions] = await Promise.all([isJiraAdmin(), listProjects().catch(() => null), listDecisions()]);
  return {
    ok: true,
    isAdmin,
    projects: projects ?? [],
    projectError: projects ? null : 'Could not load projects from Jira. Check your access and reload Setup.',
    decisionCount: decisions.length,
    sampleCount: decisions.filter((d) => d.sample).length,
    mcpUrl: MCP_URL,
  };
});

resolver.define('loadSampleData', async ({ context }) =>
  (await isJiraAdmin()) ? loadSampleData(accountOf(context)) : ADMIN_ONLY,
);

resolver.define('removeSampleData', async () => ((await isJiraAdmin()) ? removeSampleData() : ADMIN_ONLY));

resolver.define('resetRegister', async () => ((await isJiraAdmin()) ? resetRegister() : ADMIN_ONLY_RESET));

resolver.define('createSampleIssues', async ({ payload }) => {
  const projectKey = typeof payload?.projectKey === 'string' ? payload.projectKey.trim().toUpperCase() : '';
  if (!/^[A-Z][A-Z0-9_]*$/.test(projectKey)) return { ok: false, error: 'Pick a project first.' };
  const keys: string[] = [];
  const unchecked: string[] = [];
  for (const sample of SAMPLE_ISSUES) {
    const created = await createIssue(projectKey, sample.summary, sample.description).catch(() => null);
    if (!created?.ok) {
      const error = created?.error ?? 'Jira did not confirm the creation. Check the project before retrying.';
      return { ok: false, error, created: keys, unchecked };
    }
    keys.push(created.value);
    const checked = await checkIssue(created.value, 'user').catch(() => null);
    if (!checked?.ok) unchecked.push(created.value);
  }
  if (unchecked.length) return { ok: false, error: 'Some checks could not be saved.', created: keys, unchecked };
  return { ok: true, created: keys };
});

const pageToken = (value: unknown) => typeof value === 'string' && value.length <= 8192 ? value : undefined;
const decisionIds = (ids: unknown) => Array.isArray(ids)
  ? ids.slice(0, 500).map(normaliseDecisionId).filter((id): id is string => !!id)
  : [];

resolver.define('continueRecheck', async ({ payload }) => {
  const citing = decisionIds(payload?.citing);
  const ids = new Set(decisionIds(payload?.mentioning));
  const mentioning = ids.size ? (await listDecisions()).filter((d) => ids.has(d.id)) : [];
  const recheck = await recheckWorkItems({ citing, mentioning, token: pageToken(payload?.token) });
  return { ok: true, recheck: { ...recheck, decisionIds: citing } };
});

resolver.define('openConflicts', async ({ payload }) => {
  const found = await searchOpenConflicts([], 50, pageToken(payload?.nextPageToken));
  return found.ok ? { ok: true, rows: found.value, nextPageToken: found.nextPageToken } : found;
});

export const handler = resolver.getDefinitions();
