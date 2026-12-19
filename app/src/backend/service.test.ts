import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleToDecision } from '../shared/decisionFactory';
import { SAMPLE_DECISIONS, SAMPLE_ISSUES } from '../shared/sampleData';
import type { Decision, Verdict } from '../shared/types';
import { changeDecisionStatus, checkIssue, proposeRevision, updateDecision } from './service';
import { getDecision } from './store';

// Keep the service and matching logic real. Only the Forge storage and Jira boundaries are local.
const register = new Map<string, Decision>();
let stored: Verdict | null;
const issue = { key: 'DEMO-1', ...SAMPLE_ISSUES[0], labels: [] };

vi.mock('./store', () => ({
  listDecisions: async () => [...register.values()],
  getDecision: async (id: string) => register.get(id) ?? null,
  saveDecision: async (decision: Decision) => register.set(decision.id, decision),
  insertDecision: async (build: (id: string) => Decision) => {
    const decision = build('DEC-11');
    register.set(decision.id, decision);
    return decision;
  },
  claimFlag: async () => true,
}));

vi.mock('./jira', () => ({
  readIssue: async () => ({
    ok: true,
    value: { ...issue, text: [issue.summary, issue.description, ''].join('\n') },
  }),
  readVerdict: async () => ({ ok: true, value: stored }),
  writeVerdict: async (_key: string, verdict: Verdict) => {
    stored = structuredClone(verdict);
    return { ok: true, value: null };
  },
}));

beforeEach(() => {
  stored = null;
  register.clear();
  for (const sample of SAMPLE_DECISIONS) {
    register.set(sample.id, sampleToDecision(sample, 'owner', new Date('2026-11-01')));
  }
});

describe('editing a proposed replacement', () => {
  const revision = {
    statement: 'Allow MongoDB for temporary sessions only.',
    rationale: 'Session data expires within one day.',
    rejectedAlternatives: 'DynamoDB',
    watchTerms: 'dynamo',
  };

  it('keeps the predecessor through an inbox edit so approval retires the old rule and releases the ticket', async () => {
    await checkIssue(issue.key, 'user');
    expect(stored).toMatchObject({ open: 'yes', conflicts: [{ decisionId: 'DEC-7' }] });
    const proposed = await proposeRevision('DEC-7', revision, {
      accountId: 'author', issueKey: issue.key, siteUrl: null,
    });
    if (!proposed.ok) throw new Error(proposed.error);
    const { id, title } = proposed.decision;
    const rationale = 'Sessions expire after 24 hours and carry no payment data.';
    // The inbox form sends the editable fields only.
    const edited = await updateDecision(id, { title, ...revision, rationale }, 'reviewer');
    expect(edited).toMatchObject({ ok: true, decision: { status: 'Proposed', supersedesId: 'DEC-7', rationale } });
    expect(await getDecision('DEC-7')).toMatchObject({ status: 'Active' });

    const approved = await changeDecisionStatus(id, 'approve', 'reviewer');
    expect(approved).toMatchObject({ ok: true, decision: { status: 'Active', supersedesId: 'DEC-7' } });
    expect(await getDecision('DEC-7')).toMatchObject({ status: 'Superseded', supersededById: id });
    await checkIssue(issue.key, 'user');
    expect(stored).toMatchObject({ open: 'no', conflicts: [] });
  });

  it('does not let an edit redirect an existing replacement to a different decision', async () => {
    const edited = await updateDecision('DEC-8', {
      title: 'Structured logs', statement: 'Use OpenTelemetry for JSON logs.', supersedesId: 'DEC-7',
    }, 'reviewer');
    expect(edited).toMatchObject({ ok: true, decision: { supersedesId: 'DEC-2' } });
  });
});
