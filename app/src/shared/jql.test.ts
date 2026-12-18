import { describe, expect, it } from 'vitest';
import { mentionJql, mentionPhrases } from './jql';
import { sampleToDecision } from './decisionFactory';
import { SAMPLE_DECISIONS } from './sampleData';
import type { Decision, DecisionStatus } from './types';

const now = new Date('2026-12-18T10:00:00Z');
const samples = SAMPLE_DECISIONS.map((s) => sampleToDecision(s, 'acc-1', now));
const base = samples[0];
const decision = (id: string, rejected: string[], watch: string[] = [], status: DecisionStatus = 'Active'): Decision => ({
  ...base,
  id,
  status,
  rejectedAlternatives: rejected,
  watchTerms: watch,
});

describe('mentionPhrases', () => {
  it('searches every rejected alternative and watch term as lower-case words', () => {
    const phrases = mentionPhrases([decision('DEC-1', ['MongoDB', 'Manual deploys from laptops'], ['mongoose'])]);
    expect(phrases).toEqual(['mongodb', 'manual deploys from laptops', 'mongoose']);
  });
  it('also searches a two-word term as one word, like the matcher does', () => {
    expect(mentionPhrases([decision('DEC-1', ['Mongo DB'])])).toEqual(['mongo db', 'mongodb']);
  });
  it('keeps only letters and digits, so nothing needs escaping', () => {
    expect(mentionPhrases([decision('DEC-1', ['Node.js', '"Kafka" OR (RabbitMQ)'])])).toEqual([
      'node js',
      'nodejs',
      'kafka or rabbitmq',
    ]);
  });
  it('skips terms Jira cannot search: single letters and stop words only', () => {
    expect(mentionPhrases([decision('DEC-1', ['C++', 'C#', 'the', 'it'])])).toEqual([]);
  });
  it('ignores decisions that are not Active', () => {
    expect(mentionPhrases([decision('DEC-1', ['MongoDB'], [], 'Proposed'), decision('DEC-2', ['GraphQL'], [], 'Revoked')])).toEqual(
      [],
    );
  });
  it('drops duplicates and caps the list', () => {
    expect(mentionPhrases([decision('DEC-1', ['MongoDB']), decision('DEC-2', ['mongodb'])])).toEqual(['mongodb']);
    const many = decision('DEC-1', Array.from({ length: 60 }, (_, i) => `engine${i}`));
    expect(mentionPhrases([many], 40)).toHaveLength(40);
  });
});

describe('mentionJql', () => {
  it('finds open work items that name any term', () => {
    expect(mentionJql([decision('DEC-1', ['MongoDB', 'Manual deploys from laptops'])])).toBe(
      'statusCategory != Done AND (text ~ "mongodb" OR text ~ "manual deploys from laptops") ORDER BY updated DESC',
    );
  });
  it('is null when there is nothing to search', () => {
    expect(mentionJql([])).toBeNull();
    expect(mentionJql([decision('DEC-1', ['C++'])])).toBeNull();
  });
  it('builds a valid query for the whole sample register', () => {
    const jql = mentionJql(samples);
    expect(jql).not.toBeNull();
    const phrases = mentionPhrases(samples);
    expect(phrases.length).toBeGreaterThan(5);
    expect(phrases.every((p) => /^[a-z0-9]+( [a-z0-9]+)*$/.test(p))).toBe(true);
  });
});
