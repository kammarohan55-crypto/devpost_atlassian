import { describe, expect, it } from 'vitest';
import { revisedTitle, revisionDraft } from './revision';
import { sampleToDecision } from './decisionFactory';
import { SAMPLE_DECISIONS } from './sampleData';

const now = new Date('2026-12-17T10:00:00Z');
const dec7 = sampleToDecision(SAMPLE_DECISIONS.find((s) => s.id === 'DEC-7')!, 'acc-1', now);
const issueUrl = 'https://acme.atlassian.net/browse/PLAT-1';

describe('revisedTitle', () => {
  it('adds and then numbers the revised suffix', () => {
    expect(revisedTitle('Stay on PostgreSQL')).toBe('Stay on PostgreSQL (revised)');
    expect(revisedTitle('Stay on PostgreSQL (revised)')).toBe('Stay on PostgreSQL (revised 2)');
    expect(revisedTitle('Stay on PostgreSQL (Revised 2)')).toBe('Stay on PostgreSQL (revised 3)');
  });
  it('keeps the title within 120 characters', () => {
    expect(revisedTitle('x'.repeat(130)).length).toBe(120);
  });
});

describe('revisionDraft', () => {
  const change = {
    statement: 'PostgreSQL stays the system of record. Short-lived session data may use MongoDB with a 24-hour TTL.',
    rationale: 'Session writes outgrew one PostgreSQL primary and the data expires within a day.',
    rejectedAlternatives: 'MongoDB as the system of record, DynamoDB',
    watchTerms: 'dynamo, documentdb, cassandra',
  };

  it('builds a Proposed revision that supersedes the old decision', () => {
    const result = revisionDraft(dec7, change, issueUrl);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.raw).toMatchObject({
      title: 'Stay on PostgreSQL (revised)',
      statement: change.statement,
      rationale: change.rationale,
      rejectedAlternatives: ['MongoDB as the system of record', 'DynamoDB'],
      watchTerms: ['dynamo', 'documentdb', 'cassandra'],
      tags: dec7.tags,
      supersedesId: 'DEC-7',
      sourceUrls: [issueUrl],
    });
  });

  it('keeps the current lists when the person sends none', () => {
    const result = revisionDraft(dec7, { statement: 'New statement for the database decision.', rationale: change.rationale }, null);
    expect(result.ok && result.raw.rejectedAlternatives).toEqual(['MongoDB', 'DynamoDB']);
    expect(result.ok && result.raw.watchTerms).toEqual(dec7.watchTerms);
  });

  it('needs a statement, a reason and a real change', () => {
    expect(revisionDraft(dec7, { ...change, statement: ' ' }, null)).toMatchObject({ ok: false });
    expect(revisionDraft(dec7, { ...change, rationale: 'because' }, null)).toMatchObject({ ok: false });
    const same = revisionDraft(
      dec7,
      { statement: dec7.statement, rationale: change.rationale, rejectedAlternatives: 'mongodb, dynamodb', watchTerms: dec7.watchTerms },
      null,
    );
    expect(same).toMatchObject({ ok: false, error: expect.stringContaining('Change the statement') });
  });

  it('only revises Active decisions', () => {
    expect(revisionDraft({ ...dec7, status: 'Superseded' }, change, null)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Only an Active decision'),
    });
  });
});
