import { describe, expect, it } from 'vitest';
import { instantCheck, likelyReason, searchDecisions } from './matcher';
import { SAMPLE_DECISIONS } from './sampleData';
import { sampleToDecision } from './decisionFactory';

const now = new Date('2026-12-17T10:00:00Z');
const decisions = SAMPLE_DECISIONS.map((s) => sampleToDecision(s, 'acc-1', now));
const ids = (list: Array<{ decision: { id: string } }>) => list.map((m) => m.decision.id);

describe('instantCheck', () => {
  it('flags work that names a rejected option', () => {
    const result = instantCheck('Move the session store to MongoDB', decisions);
    expect(ids(result.likely)).toEqual(['DEC-7']);
    expect(result.likely[0].matchedTerm).toBe('MongoDB');
    expect(likelyReason(result.likely[0])).toBe('Mentions "MongoDB", which DEC-7 rejected.');
  });
  it('flags watch terms too, with a softer reason', () => {
    const result = instantCheck('Prototype the cache with mongoose', decisions);
    expect(ids(result.likely)).toEqual(['DEC-7']);
    expect(likelyReason(result.likely[0])).toContain('warning sign for DEC-7');
  });
  it('treats same-topic work as related, not as a conflict', () => {
    const result = instantCheck('Add an index to the postgres orders table', decisions);
    expect(result.likely).toEqual([]);
    expect(ids(result.related)).toContain('DEC-7');
  });
  it('ignores decisions that are not Active', () => {
    const plainText = instantCheck('Ship plain-text logs to the hosted log service', decisions);
    expect(ids(plainText.likely)).toEqual(['DEC-8']);
    const fraud = instantCheck('Do scoring inside the payments API process', decisions);
    expect(ids(fraud.likely)).not.toContain('DEC-10');
  });
  it('skips decisions dismissed for this work item', () => {
    const result = instantCheck('Move the session store to MongoDB', decisions, { dismissed: ['DEC-7'] });
    expect(result.likely).toEqual([]);
  });
  it('finds several conflicts at once', () => {
    const result = instantCheck('Expose a GraphQL API backed by DynamoDB', decisions);
    expect(ids(result.likely).sort()).toEqual(['DEC-3', 'DEC-7']);
  });
  it('returns nothing for unrelated work', () => {
    const result = instantCheck('Fix the typo on the pricing page', decisions);
    expect(result.likely).toEqual([]);
    expect(result.related).toEqual([]);
  });
});

describe('searchDecisions', () => {
  it('puts an exact id first', () => {
    expect(searchDecisions('what does DEC-5 say?', decisions)[0].id).toBe('DEC-5');
  });
  it('finds decisions by topic or by a rejected option', () => {
    expect(searchDecisions('database', decisions)[0].id).toBe('DEC-7');
    expect(searchDecisions('can we use MongoDB?', decisions)[0].id).toBe('DEC-7');
  });
  it('returns nothing for an empty query', () => {
    expect(searchDecisions('', decisions)).toEqual([]);
  });
});
