import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleToDecision } from '../shared/decisionFactory';
import { SAMPLE_DECISIONS, SAMPLE_ISSUES } from '../shared/sampleData';
import type { Decision, Verdict } from '../shared/types';
import { changeDecisionStatus, checkIssue, proposeRevision, reviewIdFor, saveDeepVerdict, updateDecision } from './service';
import { getDecision } from './store';

// Keep the service and matching logic real. Only the Forge storage and Jira boundaries are local.
const register = new Map<string, Decision>();
let stored: Verdict | null;
const issue = { key: 'DEMO-1', ...SAMPLE_ISSUES[0], labels: [], sample: true };

vi.mock('./store', () => ({
  listDecisions: async () => [...register.values()],
  getDecision: async (id: string) => register.get(id) ?? null,
  saveDecision: async (decision: Decision) => register.set(decision.id, decision),
  insertDecision: async (build: (id: string) => Decision) => {
    const decision = build('DEC-11');
    register.set(decision.id, decision);
    return decision;
  },
  withDecisionWrite: async (_id: string, write: () => Promise<unknown>) => write(),
  addFlags: async () => {},
  hasFlag: async () => false,
  clearDeepRequest: async () => {},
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

describe('rechecking a saved Rovo conflict after editing the cited decision', () => {
  beforeEach(async () => {
    const reviewed = await checkIssue(issue.key, 'user');
    if (!reviewed.ok) throw new Error(reviewed.error);
    const saved = await saveDeepVerdict(issue.key, {
      reviewId: reviewIdFor(reviewed.check, 'reviewer'),
      status: 'conflict',
      conflicts: 'DEC-7: MongoDB would add a second database.',
      summary: 'The team chose PostgreSQL.',
    }, 'reviewer');
    expect(saved).toMatchObject({ ok: true, verdict: { source: 'deep', open: 'yes' } });
  });

  async function editAndRecheck(changes: Partial<Decision>) {
    const current = await getDecision('DEC-7');
    const edited = await updateDecision('DEC-7', { ...current, ...changes }, 'owner');
    if (!edited.ok) throw new Error(edited.error);
    const result = await checkIssue(issue.key, 'user');
    if (!result.ok) throw new Error(result.error);
    return result.check.verdict;
  }

  it('clears the persisted block when the removed terms no longer match the issue', async () => {
    await editAndRecheck({ rejectedAlternatives: ['DynamoDB'], watchTerms: ['dynamo'] });
    expect(stored).toMatchObject({ status: 'clear', open: 'no', source: 'instant', conflicts: [], summary: null });
  });

  it('replaces the old explanation with an instant warning if the policy changes but the term still matches', async () => {
    const verdict = await editAndRecheck({ statement: 'Only the audit service may use MongoDB.' });
    expect(verdict).toMatchObject({ source: 'instant', status: 'likely', open: 'yes', summary: null });
    expect(verdict.conflicts).toMatchObject([{ decisionId: 'DEC-7', matchedTerm: 'MongoDB' }]);
  });

  it('keeps the saved judgement when the reviewer only clarifies the rationale', async () => {
    const verdict = await editAndRecheck({ rationale: 'Fewer databases make on-call simpler.' });
    expect(verdict).toMatchObject({ source: 'deep', status: 'conflict', summary: 'The team chose PostgreSQL.' });
  });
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
