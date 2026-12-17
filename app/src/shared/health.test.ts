import { describe, expect, it } from 'vitest';
import { healthSignals, needingAttention } from './health';
import { sampleToDecision } from './decisionFactory';
import { SAMPLE_DECISIONS } from './sampleData';

const now = new Date('2026-12-17T10:00:00Z');
const today = '2026-12-17';
const base = sampleToDecision(SAMPLE_DECISIONS.find((s) => s.id === 'DEC-7')!, null, now);
const withStats = (flagged: number, acknowledged: number, dismissed: number) => ({
  ...base,
  stats: { flagged, acknowledged, dismissed },
});

describe('healthSignals', () => {
  it('is quiet for a healthy decision', () => {
    expect(healthSignals(withStats(1, 1, 1), today)).toEqual([]);
  });

  it('asks to revisit after repeated exceptions and to tune after false alarms', () => {
    expect(healthSignals(withStats(3, 2, 2), today).map((s) => s.kind)).toEqual(['exceptions', 'false-alarms']);
  });

  it('reports friction from many flags and a passed review date', () => {
    const due = { ...withStats(5, 0, 0), reviewBy: '2026-12-01' };
    expect(healthSignals(due, today).map((s) => s.kind)).toEqual(['review-due', 'friction']);
  });

  it('ignores decisions that are not Active', () => {
    expect(healthSignals({ ...withStats(9, 9, 9), status: 'Superseded' }, today)).toEqual([]);
  });
});

describe('needingAttention', () => {
  it('lists only decisions with signals, most signals first', () => {
    const quiet = withStats(0, 0, 0);
    const one = { ...withStats(0, 2, 0), id: 'DEC-2' };
    const two = { ...withStats(0, 2, 2), id: 'DEC-3' };
    expect(needingAttention([quiet, one, two], today).map((e) => e.decision.id)).toEqual(['DEC-3', 'DEC-2']);
  });

  it('flags the sample decision whose review date has passed', () => {
    const sample = SAMPLE_DECISIONS.map((s) => sampleToDecision(s, null, now));
    const flagged = needingAttention(sample, today).map((e) => e.decision.title);
    expect(flagged).toContain('Kafka carries asynchronous events');
  });
});
