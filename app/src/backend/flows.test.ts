// Exercise the deployed handlers together. Only Forge APIs and the resolver transport are stubbed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkChangeAction, getDecisionAction, saveVerdictAction } from './actions';
import { checkIssue, loadSampleData, recheckWorkItems, updateDecision } from './service';
import { getDecision } from './store';
import { onIssueEvent } from './trigger';
import { recheckText } from '../shared/recheck';
import { SAMPLE_ISSUES } from '../shared/sampleData';
import type { Decision, Verdict } from '../shared/types';
import './resolvers';

const { handlers } = vi.hoisted(() => ({ handlers: {} as Record<string, (input: any) => Promise<any>> }));
vi.mock('@forge/resolver', () => ({
  default: class {
    define(name: string, callback: (input: any) => Promise<any>) { handlers[name] = callback; }
    getDefinitions() { return handlers; }
  },
}));

const kv = new Map<string, unknown>();
let failTransaction = false;
let failHistory = false;
vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: (prefix: string) => prefix },
  kvs: {
    get: async (key: string) => structuredClone(kv.get(key)),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (failHistory && key.startsWith('decision:')) throw new Error('Simulated history write failure');
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && kv.has(key)) throw new Error('Key already exists');
      kv.set(key, structuredClone(value));
    },
    delete: async (key: string) => kv.delete(key),
    query: () => ({
      where: (_field: string, prefix: string) => ({
        limit: () => ({
          getMany: async () => ({
            results: Array.from(kv).filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value: structuredClone(value) })),
          }),
        }),
      }),
    }),
    transact: () => {
      const writes = new Map<string, unknown>();
      return {
        set(key: string, value: unknown) { writes.set(key, structuredClone(value)); return this; },
        async execute() {
          if (failTransaction) throw new Error('Simulated transaction failure');
          writes.forEach((value, key) => kv.set(key, value));
        },
      };
    },
  },
}));

type Ticket = { summary: string; description: unknown; labels: string[]; properties: Record<string, unknown> };
const tickets = new Map<string, Ticket>();
const verdicts = new Map<string, Verdict>();
const denied = new Set<string>();
const refused = new Set<string>();
let failCreate = 0;
let failSearch = false;
let failProjectList = false;
let failVisibility = false;
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
async function jira(actor: string, url: string, init?: RequestInit) {
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.includes('/mypermissions')) return response({ permissions: { ADMINISTER: { havePermission: true } } });
  if (url.includes('/project/search')) return response({ values: [] }, failProjectList ? 503 : 200);
  if (url.includes('/project/')) return response({ issueTypes: [{ name: 'Task', id: '4' }] });
  if (url.endsWith('/issue') && init?.method === 'POST') {
    const key = 'NEW-' + (tickets.size + 1);
    if (failCreate === tickets.size + 1) return response({}, 400);
    const properties = Object.fromEntries((body.properties ?? []).map((p: any) => [p.key, p.value]));
    tickets.set(key, { labels: [], ...body.fields, properties });
    return response({ key }, 201);
  }
  if (url.endsWith('/issue/bulkfetch')) {
    expect(actor).toBe('user');
    const keys = body.issueIdsOrKeys.filter((key: string) => tickets.has(key) && !denied.has(key));
    return response({ issues: keys.map((key: string) => ({ key })) }, failVisibility ? 503 : 200);
  }
  if (url.endsWith('/search/jql')) {
    if (failSearch) return response({}, 503);
    const allKeys = [...tickets.keys()];
    const offset = body.nextPageToken ? allKeys.indexOf(body.nextPageToken) + 1 : 0;
    const keys = allKeys.slice(offset).filter((key) => !denied.has(key) &&
      (!body.jql.includes('.open =') || verdicts.get(key)?.open === 'yes'));
    const page = keys.slice(0, body.maxResults);
    const end = page.length;
    return response({
      issues: page.map((key) => ({ key, properties: { 'precedent-verdict': verdicts.get(key) } })),
      nextPageToken: end < keys.length ? page.at(-1) : undefined, isLast: end >= keys.length,
    });
  }
  const key = /\/issue\/([A-Z]+-\d+)/.exec(url)?.[1];
  if (!key) throw Error('Unexpected Jira request ' + url);
  const issue = tickets.get(key);
  if (!issue || (actor === 'user' && denied.has(key))) return response({}, 404);
  if (url.includes('/properties/')) {
    if (init?.method === 'PUT') {
      if (refused.has(actor)) return response({}, 403);
      verdicts.set(key, body);
      return response({});
    }
    return response({ value: verdicts.get(key) }, verdicts.has(key) ? 200 : 404);
  }
  return response({ key, fields: issue, properties: url.includes('properties=') ? issue.properties : {} });
}
vi.mock('@forge/api', () => ({
  route: (strings: TemplateStringsArray, ...args: string[]) => String.raw(strings, ...args),
  default: {
    asUser: () => ({ requestJira: (url: string, init?: RequestInit) => jira('user', url, init) }),
    asApp: () => ({ requestJira: (url: string, init?: RequestInit) => jira('app', url, init) }),
  },
}));

const context = { principal: { accountId: 'reviewer' }, accountId: 'reviewer', siteUrl: 'https://test.atlassian.net' };
const add = (key: string, summary = SAMPLE_ISSUES[0].summary, labels = ['precedent-sample']) =>
  tickets.set(key, { summary, labels, description: null, properties: {} });
const original = async () => (await getDecision('DEC-7'))!;
const review = async (key = 'DEMO-1') => checkChangeAction({ issueKey: key }, context) as Promise<any>;
const confirm = (reviewId: unknown, issueKey = 'DEMO-1', actor = context) =>
  saveVerdictAction({ issueKey, reviewId, status: 'clear', summary: 'Removing a driver is fine.' }, actor);

beforeEach(async () => {
  kv.clear();
  failTransaction = false;
  failHistory = false;
  verdicts.clear();
  tickets.clear();
  denied.clear();
  refused.clear();
  failCreate = 0;
  failSearch = failProjectList = failVisibility = false;
  await loadSampleData('owner');
  add('DEMO-1', SAMPLE_ISSUES[1].summary);
});

describe('Rovo read and confirmation', () => {
  it('accepts an unchanged instant result saved concurrently with a different timestamp', async () => {
    const { reviewId } = await review();
    const previous = verdicts.get('DEMO-1')!;
    verdicts.set('DEMO-1', { ...previous, checkedAt: new Date(Date.parse(previous.checkedAt) + 25).toISOString() });
    expect(await confirm(reviewId)).toMatchObject({ saved: true });
  });
  it('reports the saved verdict separately if activity cannot be recorded', async () => {
    const { reviewId } = await review();
    failHistory = true;
    expect(await confirm(reviewId)).toMatchObject({ saved: true, warning: expect.stringMatching(/activity/i) });
    expect(verdicts.get('DEMO-1')?.status).toBe('clear');
  });
  it('returns a short review reference that works for the reviewed ticket', async () => {
    const { reviewId } = await review();
    expect(reviewId).toMatch(/^[a-f0-9]{16}$/);
    expect(await confirm(reviewId)).toMatchObject({ saved: true });
    expect(verdicts.get('DEMO-1')).toMatchObject({ source: 'deep', status: 'clear' });
  });
  it('rejects the old answer after an edit even when two checks overlap', async () => {
    const earlier = await review();
    add('DEMO-1');
    const later = await review();
    expect(await confirm(earlier.reviewId)).toMatchObject({ saved: false, error: expect.stringMatching(/check-change/) });
    expect(verdicts.get('DEMO-1')?.open).toBe('yes');
    expect(await saveVerdictAction({
      issueKey: 'DEMO-1', reviewId: later.reviewId, status: 'conflict', conflicts: 'DEC-7: Reject MongoDB.',
    }, context)).toMatchObject({ saved: true });
  });
  it('rejects missing, cross-actor, cross-issue and outdated policy references', async () => {
    const { reviewId } = await review();
    add('DEMO-2', SAMPLE_ISSUES[1].summary);
    await review('DEMO-2');
    expect(await confirm(undefined)).toMatchObject({ saved: false });
    expect(await confirm(reviewId, 'DEMO-2')).toMatchObject({ saved: false });
    expect(await confirm(reviewId, 'DEMO-1', { ...context, principal: { accountId: 'other' } })).toMatchObject({ saved: false });
    await updateDecision('DEC-7', { ...await original(), statement: 'Use MongoDB for sessions now.' }, 'owner');
    expect(await confirm(reviewId)).toMatchObject({ saved: false });
    expect(verdicts.get('DEMO-1')?.source).toBe('instant');
  });
  it('rejects an older confirmation after a different verdict has been recorded', async () => {
    const { reviewId } = await review();
    await confirm(reviewId);
    expect(await confirm(reviewId)).toMatchObject({ saved: false });
    expect((await original()).stats.dismissed).toBe(1);
  });
});

describe('persistence and setup failures', () => {
  it('reports a refused check, counts nothing, and allows a user retry once', async () => {
    refused.add('app');
    refused.add('user');
    const result = await checkIssue('DEMO-1', 'user');
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/save/) });
    expect(verdicts.size).toBe(0);
    expect((await original()).stats.flagged).toBe(0);
    refused.delete('user');
    await checkIssue('DEMO-1', 'user');
    await checkIssue('DEMO-1', 'user');
    expect((await original()).stats.flagged).toBe(1);
  });
  it('does not count a failed clear as a released ticket', async () => {
    await review();
    refused.add('app');
    refused.add('user');
    await updateDecision('DEC-7', { ...await original(), rejectedAlternatives: [], watchTerms: [] }, 'owner');
    expect(await recheckWorkItems({ citing: ['DEC-7'] })).toMatchObject({ cleared: 0, failed: 1 });
    expect(verdicts.get('DEMO-1')?.open).toBe('yes');
  });
  it('shows created keys when the second creation fails or checking fails', async () => {
    tickets.clear();
    failCreate = 2;
    const input = { payload: { projectKey: 'NEW' } };
    expect(await handlers.createSampleIssues(input)).toMatchObject({ ok: false, created: ['NEW-1'] });
    tickets.clear();
    failCreate = 0;
    refused.add('app');
    refused.add('user');
    expect(await handlers.createSampleIssues(input)).toMatchObject({ ok: false, created: ['NEW-1', 'NEW-2'] });
  });
});

describe('sample isolation and setup', () => {
  it('keeps sample policies off unrelated work and allows free-text MCP checks', async () => {
    add('REAL-1', 'Try MongoDB for sessions', []);
    await onIssueEvent({ issue: { key: 'REAL-1' } });
    expect(verdicts.get('REAL-1')?.open).toBe('no');
    expect((await original()).stats.flagged).toBe(0);
    const normal = await review('REAL-1');
    expect(JSON.stringify(normal)).not.toContain('DEC-7');
    const test = await review();
    expect(test.likelyConflicts[0].id).toBe('DEC-7');
    expect(test.labels).not.toContain('precedent-sample');
    expect(await checkChangeAction({ changeDescription: 'Move sessions to MongoDB' }, context))
      .toMatchObject({ verdict: 'LIKELY_CONFLICT', likelyConflicts: [{ id: 'DEC-7' }] });
  });
  it('marks both sample work items at creation, independent of the project label field', async () => {
    tickets.clear();
    const result = await handlers.createSampleIssues({ payload: { projectKey: 'NEW' } });
    expect(result).toMatchObject({ ok: true, created: ['NEW-1', 'NEW-2'] });
    for (const [key, item] of tickets) {
      expect(item.properties['precedent-sample']).toBe(true);
      expect(item.labels).toEqual([]);
      expect(verdicts.get(key)?.open).toBe('yes');
    }
    expect((await original()).stats.flagged).toBe(2);
  });
  it('a replacement of a sample stays in the sample, and a real decision protects ordinary work', async () => {
    const { decision } = await handlers.saveDecision({ context, payload: { fields: {
      title: 'Keep sample data in PostgreSQL', statement: 'Sample policy', rejectedAlternatives: ['MongoDB'], supersedesId: 'DEC-7',
    } } });
    expect((await getDecision(decision.id))?.sample).toBe(true);
    add('REAL-1', 'MongoDB and NewStorage', []);
    await handlers.saveDecision({ context, payload: { fields: {
      title: 'Real policy', statement: 'Use disk', rejectedAlternatives: ['NewStorage'],
    } } });
    const check = await review('REAL-1');
    expect(check.likelyConflicts.map((d: Decision) => d.title)).toEqual(['Real policy']);
    expect(await confirm(check.reviewId, 'REAL-1')).toMatchObject({ saved: true });
  });
  it('distinguishes a project lookup outage from an empty Jira site', async () => {
    expect(await handlers.getSetup({})).toMatchObject({ projects: [], projectError: null });
    failProjectList = true;
    expect((await handlers.getSetup({})).projectError).toMatch(/project/i);
  });
});

describe('register history visibility', () => {
  const lookup = async (id = 'DEC-7') => (await handlers.listDecisions({ context })).decisions.find((d: Decision) => d.id === id);
  beforeEach(async () => {
    await review();
    await handlers.acknowledge({ context: { ...context, extension: { issue: { key: 'DEMO-1' } } }, payload: { reason: 'Confidential exception' } });
  });
  it('filters issue events including notes and actors on the register, MCP and edit response', async () => {
    expect(JSON.stringify(await lookup())).toContain('Confidential exception');
    expect(JSON.stringify(await getDecisionAction({ decisionId: 'DEC-7' }))).toContain('Confidential exception');
    denied.add('DEMO-1');
    const saved = await handlers.saveDecision({ context, payload: { id: 'DEC-7', fields: { ...await original(), rationale: 'Clarify.' } } });
    for (const view of [await lookup(), await getDecisionAction({ decisionId: 'DEC-7' }), saved]) {
      expect(JSON.stringify(view)).not.toMatch(/DEMO-1|Confidential exception/);
    }
    expect((await lookup()).stats.acknowledged).toBe(1);
  });
  it('keeps protected links private across an edit and fails closed on Jira errors', async () => {
    const link = context.siteUrl + '/browse/DEMO-1';
    await updateDecision('DEC-7', { ...await original(), sourceUrls: [link, 'https://example.org/adr'] }, 'owner');
    expect((await lookup()).sourceUrls).toContain(link);
    failVisibility = true;
    const filtered = await lookup();
    expect(filtered.sourceUrls).toEqual(['https://example.org/adr']);
    expect(JSON.stringify(filtered)).not.toContain('Confidential exception');
    expect(JSON.stringify(await getDecisionAction({ decisionId: 'DEC-7' }))).not.toContain('DEMO-1');
    await handlers.saveDecision({ context, payload: { id: 'DEC-7', fields: { ...filtered, rationale: 'A better rationale' } } });
    expect((await original()).sourceUrls).toContain(link);
  });
});

describe('decision activity under concurrent writes', () => {
  it('preserves both first flags, a simultaneous edit and only one flag for duplicate deliveries', async () => {
    add('DEMO-2');
    const decision = await original();
    await Promise.all([
      checkIssue('DEMO-1', 'app'), checkIssue('DEMO-2', 'user'), checkIssue('DEMO-1', 'user'),
      updateDecision('DEC-7', { ...decision, rationale: 'Edited while two checks ran.' }, 'owner'),
    ]);
    const after = await original();
    expect(after.stats.flagged).toBe(2);
    expect(after.rationale).toBe('Edited while two checks ran.');
    expect(after.history.filter((e) => e.type === 'flagged').map((e) => e.issueKey).sort()).toEqual(['DEMO-1', 'DEMO-2']);
    expect(after.history.some((e) => e.type === 'edited')).toBe(true);
  });
  it('does not lose an exception or dismissal when they arrive at the same time', async () => {
    add('DEMO-2');
    await review();
    await review('DEMO-2');
    const from = (key: string) => ({ ...context, extension: { issue: { key } } });
    await Promise.all([
      handlers.acknowledge({ context: from('DEMO-1'), payload: { reason: 'Accepted trial' } }),
      handlers.dismiss({ context: from('DEMO-2'), payload: { decisionId: 'DEC-7' } }),
    ]);
    expect((await original()).stats).toEqual({ flagged: 2, acknowledged: 1, dismissed: 1 });
  });
  it('does not strand a marker if a flag transaction fails and a later check retries', async () => {
    failTransaction = true;
    expect(await checkIssue('DEMO-1', 'user')).toMatchObject({ ok: true, warning: expect.stringMatching(/activity/i) });
    expect((await original()).stats.flagged).toBe(0);
    expect(kv.has('flagged:DEC-7:DEMO-1')).toBe(false);
    failTransaction = false;
    await checkIssue('DEMO-1', 'user');
    expect((await original()).stats.flagged).toBe(1);
    expect(kv.has('flagged:DEC-7:DEMO-1')).toBe(true);
  });
});

describe('recheck progress and search boundaries', () => {
  const resume = async (next: unknown) => (await handlers.continueRecheck({ context, payload: next })).recheck;

  it('pages past 50 rows and clears 51 visible blocks in batches of 20 without touching a hidden ticket', async () => {
    await review();
    const fixture = verdicts.get('DEMO-1')!;
    for (let i = 2; i <= 52; i++) {
      add('DEMO-' + i);
      verdicts.set('DEMO-' + i, structuredClone(fixture));
    }
    denied.add('DEMO-52');
    const page = await handlers.openConflicts({ payload: {} });
    expect(page.rows).toHaveLength(50);
    expect(page.nextPageToken).toBeTruthy();
    const last = await handlers.openConflicts({ payload: { nextPageToken: page.nextPageToken } });
    expect(last.rows.map((r: any) => r.key)).toEqual(['DEMO-51']);
    const { recheck } = await handlers.changeStatus({ context, payload: { id: 'DEC-7', action: 'revoke' } });
    expect(recheck.cleared).toBe(20);
    expect(recheckText(recheck)).toMatch(/more/i);
    const second = await resume(recheck.next);
    expect(second.cleared).toBe(20);
    const third = await resume(second.next);
    expect(third.cleared).toBe(11);
    expect(third.next).toBeUndefined();
    expect([...verdicts.entries()].filter(([, v]) => v.open === 'yes').map(([k]) => k)).toEqual(['DEMO-52']);
  });
  it('reports a search failure and resumes without repeating the decision edit', async () => {
    await review();
    failSearch = true;
    const { recheck } = await handlers.changeStatus({ context, payload: { id: 'DEC-7', action: 'revoke' } });
    expect(recheckText(recheck)).toMatch(/search failed/i);
    expect(verdicts.get('DEMO-1')?.open).toBe('yes');
    failSearch = false;
    expect((await resume(recheck.next)).cleared).toBe(1);
    expect((await original()).history.filter((e) => e.type === 'revoked')).toHaveLength(1);
  });
  it('resumes mention search for a newly active rule after the first 20 matches', async () => {
    for (let i = 2; i <= 21; i++) add('DEMO-' + i);
    const { recheck } = await handlers.saveDecision({ context, payload: { fields: {
      title: 'New rule', statement: 'Use SQL', rejectedAlternatives: ['MongoDB'],
    } } });
    expect(recheck.flagged).toBe(20);
    expect(recheck.next).toBeDefined();
    const last = await resume(recheck.next);
    expect(last.flagged).toBe(1);
    expect(last.next).toBeUndefined();
    expect((await getDecision('DEC-11'))?.stats.flagged).toBe(21);
  });
});
