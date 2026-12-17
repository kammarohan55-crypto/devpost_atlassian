// Resolver functions for the UI Kit screens (issue panel and register page).
// The acting user and the work item come from the invocation context, never
// from the payload, so a crafted request can't act on another work item.

import Resolver from '@forge/resolver';
import type { Decision } from '../shared/types';
import { MCP_URL } from '../shared/types';
import { SAMPLE_ISSUES } from '../shared/sampleData';
import { normaliseDecisionId } from '../shared/verdict';
import { getDeepRequest, listDecisions, markDeepRequest } from './store';
import { createIssue, isJiraAdmin, listProjects, readVerdict, searchOpenConflicts } from './jira';
import {
  acknowledgeIssue,
  changeDecisionStatus,
  checkIssue,
  createDecision,
  dismissForIssue,
  loadSampleData,
  removeSampleData,
  updateDecision,
  type StatusAction,
} from './service';

type Ctx = { accountId?: string; extension?: { issue?: { key?: string } } };

const resolver = new Resolver();
const accountOf = (context: unknown) => (context as Ctx)?.accountId ?? null;
const issueKeyOf = (context: unknown) => (context as Ctx)?.extension?.issue?.key ?? null;
const NOT_ON_ISSUE = { ok: false, error: 'Open Precedent from a work item.' };
const ADMIN_ONLY = { ok: false, error: 'Only Jira admins can change sample data.' };

const panelView = (d: Decision) => ({
  id: d.id,
  title: d.title,
  statement: d.statement,
  rationale: d.rationale,
  rejectedAlternatives: d.rejectedAlternatives,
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
  const wanted = new Set([...verdict.conflicts, ...verdict.related].map((c) => c.decisionId));
  return {
    ok: true,
    issueKey,
    verdict,
    decisions: decisions.filter((d) => wanted.has(d.id)).map(panelView),
    activeCount: decisions.filter((d) => d.status === 'Active').length,
    registerSize: decisions.length,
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
  const verdict = await readVerdict(issueKey, 'user');
  return { ok: true, source: verdict?.source ?? null, checkedAt: verdict?.checkedAt ?? null };
});

resolver.define('acknowledge', async ({ payload, context }) => {
  const issueKey = issueKeyOf(context);
  return issueKey ? acknowledgeIssue(issueKey, payload?.reason, accountOf(context)) : NOT_ON_ISSUE;
});

resolver.define('dismiss', async ({ payload, context }) => {
  const issueKey = issueKeyOf(context);
  return issueKey ? dismissForIssue(issueKey, payload?.decisionId, accountOf(context)) : NOT_ON_ISSUE;
});

resolver.define('listDecisions', async () => ({ ok: true, decisions: await listDecisions() }));

resolver.define('saveDecision', async ({ payload, context }) => {
  const fields = (payload?.fields ?? {}) as Record<string, unknown>;
  const id = normaliseDecisionId(payload?.id);
  if (id) return updateDecision(id, fields, accountOf(context));
  return createDecision(fields, { accountId: accountOf(context), origin: 'human', status: 'Active' });
});

resolver.define('changeStatus', async ({ payload, context }) => {
  const id = normaliseDecisionId(payload?.id);
  const action = payload?.action === 'approve' || payload?.action === 'revoke' ? (payload.action as StatusAction) : null;
  if (!id || !action) return { ok: false, error: 'Pick a decision and an action.' };
  return changeDecisionStatus(id, action, accountOf(context));
});

resolver.define('getSetup', async () => {
  const [isAdmin, projects, decisions] = await Promise.all([isJiraAdmin(), listProjects(), listDecisions()]);
  return {
    ok: true,
    isAdmin,
    projects,
    decisionCount: decisions.length,
    sampleCount: decisions.filter((d) => d.sample).length,
    mcpUrl: MCP_URL,
  };
});

resolver.define('loadSampleData', async ({ context }) =>
  (await isJiraAdmin()) ? loadSampleData(accountOf(context)) : ADMIN_ONLY,
);

resolver.define('removeSampleData', async () => ((await isJiraAdmin()) ? removeSampleData() : ADMIN_ONLY));

resolver.define('createSampleIssues', async ({ payload }) => {
  const projectKey = typeof payload?.projectKey === 'string' ? payload.projectKey.trim().toUpperCase() : '';
  if (!/^[A-Z][A-Z0-9_]*$/.test(projectKey)) return { ok: false, error: 'Pick a project first.' };
  const keys: string[] = [];
  for (const sample of SAMPLE_ISSUES) {
    const created = await createIssue(projectKey, sample.summary, sample.description);
    if (!created.ok) return { ok: false, error: created.error, created: keys };
    keys.push(created.value);
    await checkIssue(created.value, 'user');
  }
  return { ok: true, created: keys };
});

resolver.define('openConflicts', async () => {
  const found = await searchOpenConflicts();
  return found.ok ? { ok: true, rows: found.value } : found;
});

export const handler = resolver.getDefinitions();
