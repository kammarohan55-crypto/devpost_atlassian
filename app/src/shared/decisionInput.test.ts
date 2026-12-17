import { describe, expect, it } from 'vitest';
import { normalizeDraft } from './decisionInput';

describe('normalizeDraft', () => {
  it('cleans and caps the fields', () => {
    const r = normalizeDraft({
      title: '  Stay on PostgreSQL ',
      statement: 'No new database engines.',
      rejectedAlternatives: 'MongoDB, DynamoDB',
      watchTerms: 'Mongo; Mongoose',
      tags: 'Data Platform, database',
      decidedOn: '2025-03-12',
      reviewBy: 'next year',
      sourceUrl: 'https://example.com/adr/7',
      supersedesId: 'dec-2',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.title).toBe('Stay on PostgreSQL');
    expect(r.draft.rejectedAlternatives).toEqual(['MongoDB', 'DynamoDB']);
    expect(r.draft.watchTerms).toEqual(['mongo', 'mongoose']);
    expect(r.draft.tags).toEqual(['data-platform', 'database']);
    expect(r.draft.decidedOn).toBe('2025-03-12');
    expect(r.draft.reviewBy).toBeNull();
    expect(r.draft.sourceUrls).toEqual(['https://example.com/adr/7']);
    expect(r.draft.supersedesId).toBe('DEC-2');
  });
  it('requires a title and a statement', () => {
    expect(normalizeDraft({ title: 'x', statement: 'Long enough' }).ok).toBe(false);
    expect(normalizeDraft({ title: 'Good title', statement: '' }).ok).toBe(false);
  });
  it('rejects a malformed superseded id and non-http links', () => {
    expect(normalizeDraft({ title: 'Title', statement: 'Statement', supersedesId: 'seven' }).ok).toBe(false);
    const r = normalizeDraft({ title: 'Title', statement: 'Statement', sourceUrls: 'javascript:alert(1)' });
    expect(r.ok && r.draft.sourceUrls).toEqual([]);
  });
});
