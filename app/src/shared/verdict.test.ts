import { describe, expect, it } from 'vitest';
import {
  acknowledgeVerdict,
  citesAny,
  decisionFingerprint,
  deepVerdictStale,
  clearedByDeep,
  coerceVerdict,
  dismissInVerdict,
  nextDeepVerdict,
  nextInstantVerdict,
  parseConflicts,
  parseDeepInput,
  resolveIssueKey,
  sameVerdict,
  shouldWaitForDeep,
} from './verdict';
import { sampleToDecision } from './decisionFactory';
import { SAMPLE_DECISIONS } from './sampleData';
import type { Decision, DecisionStatus } from './types';

const now = new Date('2026-12-17T10:00:00Z');
const dec7 = { decisionId: 'DEC-7', title: 'Stay on PostgreSQL', reason: 'Mentions "MongoDB".', matchedTerm: 'MongoDB' };
const dec3 = { decisionId: 'DEC-3', title: 'REST', reason: 'Mentions "GraphQL".', matchedTerm: 'GraphQL' };
const instant = (likely = [dec7], textHash = 'h1', prev = null as ReturnType<typeof coerceVerdict>) =>
  nextInstantVerdict(prev, { textHash, likely, related: [], now });

describe('resolveIssueKey', () => {
  it('prefers the deterministic context key over the LLM input', () => {
    expect(resolveIssueKey('ACME-9', 'acme-12')).toBe('ACME-12');
  });
  it('falls back to a well-formed input key and rejects junk', () => {
    expect(resolveIssueKey(' acme-3 ', undefined)).toBe('ACME-3');
    expect(resolveIssueKey('ACME-0', null)).toBeNull();
    expect(resolveIssueKey('../secret', null)).toBeNull();
  });
});

describe('parseConflicts', () => {
  it('reads a JSON array and the plain-text form', () => {
    expect(parseConflicts('[{"decisionId":"dec-7","reason":"MongoDB"}]')).toEqual([{ decisionId: 'DEC-7', reason: 'MongoDB' }]);
    expect(parseConflicts('DEC-7: uses MongoDB; DEC-3 - adds GraphQL')).toEqual([
      { decisionId: 'DEC-7', reason: 'uses MongoDB' },
      { decisionId: 'DEC-3', reason: 'adds GraphQL' },
    ]);
  });
  it('drops duplicates, bad ids and empty input', () => {
    expect(parseConflicts('DEC-7: a; DEC-7: b; XYZ: c')).toEqual([{ decisionId: 'DEC-7', reason: 'a' }]);
    expect(parseConflicts('')).toEqual([]);
    expect(parseConflicts(undefined)).toEqual([]);
  });
});

describe('parseDeepInput', () => {
  const active = new Set(['DEC-7']);
  it('accepts a conflict that cites an Active decision', () => {
    const r = parseDeepInput({ status: 'Conflict', conflicts: 'DEC-7: MongoDB' }, active);
    expect(r).toEqual({ ok: true, status: 'conflict', conflicts: [{ decisionId: 'DEC-7', reason: 'MongoDB' }], summary: null });
  });
  it('rejects a conflict that only cites unknown decisions', () => {
    expect(parseDeepInput({ status: 'conflict', conflicts: 'DEC-99: invented' }, active).ok).toBe(false);
  });
  it('rejects an unknown status', () => {
    expect(parseDeepInput({ status: 'maybe' }, active).ok).toBe(false);
  });
});

describe('nextInstantVerdict', () => {
  it('marks a keyword hit as an open likely conflict', () => {
    const v = instant();
    expect(v.status).toBe('likely');
    expect(v.source).toBe('instant');
    expect(v.open).toBe('yes');
    expect(v.decisionIdsText).toBe('DEC7');
  });
  it('is clear when nothing matched', () => {
    const v = instant([]);
    expect(v.status).toBe('clear');
    expect(v.open).toBe('no');
  });
  it('keeps a Deep check result while the text is unchanged', () => {
    const deep = nextDeepVerdict(null, { status: 'clear', conflicts: [], textHash: 'h1', now, by: 'acc-1', summary: null });
    expect(instant([dec7], 'h1', deep)).toBe(deep);
    expect(instant([dec7], 'h2', deep).source).toBe('instant');
  });
  it('keeps an acknowledgement only while it covers every conflict', () => {
    const acked = acknowledgeVerdict(instant(), { by: 'acc-1', reason: 'Approved spike', now });
    expect(instant([dec7], 'h2', acked).acknowledged).toBe(true);
    const widened = instant([dec7, dec3], 'h3', acked);
    expect(widened.acknowledged).toBe(false);
    expect(widened.open).toBe('yes');
  });
  it('remembers dismissed decisions', () => {
    const dismissed = dismissInVerdict(instant(), 'DEC-7');
    const again = instant([dec7], 'h2', dismissed);
    expect(again.status).toBe('clear');
    expect(again.dismissed).toEqual(['DEC-7']);
  });
});

describe('acknowledge and dismiss', () => {
  it('acknowledging closes the conflict and records who and why', () => {
    const v = acknowledgeVerdict(instant(), { by: 'acc-1', reason: '  Approved by the architect  ', now });
    expect(v.open).toBe('no');
    expect(v.status).toBe('likely');
    expect(v.acknowledgedReason).toBe('Approved by the architect');
    expect(v.acknowledgedIds).toEqual(['DEC-7']);
  });
  it('dismissing the last conflict clears the verdict', () => {
    const v = dismissInVerdict(instant([dec7, dec3]), 'DEC-7');
    expect(v.status).toBe('likely');
    const cleared = dismissInVerdict(v, 'DEC-3');
    expect(cleared.status).toBe('clear');
    expect(cleared.open).toBe('no');
  });
});

describe('coerceVerdict', () => {
  it('upgrades a version 1 property from the spike', () => {
    const v = coerceVerdict({
      checkedAt: '2026-11-08T00:00:00Z',
      status: 'conflict',
      conflicts: [{ decisionId: 'DEC-7', reason: 'x' }],
      acknowledged: false,
      acknowledgedBy: null,
    });
    expect(v?.version).toBe(2);
    expect(v?.source).toBe('deep');
    expect(v?.open).toBe('yes');
  });
  it('returns null for junk', () => {
    expect(coerceVerdict(null)).toBeNull();
    expect(coerceVerdict({ status: 'nope' })).toBeNull();
  });
});

describe('sameVerdict', () => {
  it('ignores the timestamp but not the meaning', () => {
    const a = instant();
    const b = nextInstantVerdict(null, { textHash: 'h1', likely: [dec7], related: [], now: new Date() });
    expect(sameVerdict(a, b)).toBe(true);
    expect(sameVerdict(a, instant([]))).toBe(false);
    expect(sameVerdict(null, null)).toBe(true);
  });
});

describe('Deep check summary and cleared flags', () => {
  const active = new Set(['DEC-7', 'DEC-3']);
  it('keeps a short summary from the agent', () => {
    const parsed = parseDeepInput({ status: 'clear', summary: '  DEC-7 is related: removing MongoDB agrees with it.  ' }, active);
    expect(parsed.ok && parsed.summary).toBe('DEC-7 is related: removing MongoDB agrees with it.');
    const long = parseDeepInput({ status: 'clear', summary: 'x'.repeat(900) }, active);
    expect(long.ok && long.summary?.length).toBe(300);
    const none = parseDeepInput({ status: 'clear', summary: 42 }, active);
    expect(none.ok && none.summary).toBeNull();
  });
  it('stores the summary on a deep verdict and drops it on a new instant verdict', () => {
    const deep = nextDeepVerdict(instant(), { status: 'clear', conflicts: [], textHash: 'h1', now, by: 'u1', summary: 'Agrees with DEC-7.' });
    expect(deep.summary).toBe('Agrees with DEC-7.');
    expect(coerceVerdict(JSON.parse(JSON.stringify(deep)))?.summary).toBe('Agrees with DEC-7.');
    expect(instant([dec7], 'h2', deep).summary).toBeNull();
    expect(instant([dec7], 'h1', deep).summary).toBe('Agrees with DEC-7.');
  });
  it('lists the flags a Deep check cleared, which count as false alarms', () => {
    const before = instant([dec7, dec3]);
    const deep = nextDeepVerdict(before, {
      status: 'conflict',
      conflicts: [{ decisionId: 'DEC-3', reason: 'Adds GraphQL.' }],
      textHash: 'h1',
      now,
      by: null,
      summary: null,
    });
    expect(clearedByDeep(before, deep)).toEqual(['DEC-7']);
    expect(clearedByDeep(null, deep)).toEqual([]);
    expect(clearedByDeep(instant([]), deep)).toEqual([]);
  });
});

describe('shouldWaitForDeep', () => {
  const requested = '2026-12-17T10:00:00.000Z';
  const at = (iso: string) => new Date(iso);
  it('waits after a recent request until a newer deep verdict arrives', () => {
    expect(shouldWaitForDeep(instant(), requested, at('2026-12-17T10:01:00Z'))).toBe(true);
    const deep = nextDeepVerdict(instant(), { status: 'clear', conflicts: [], textHash: 'h1', now: at('2026-12-17T10:00:30Z'), by: null, summary: null });
    expect(shouldWaitForDeep(deep, requested, at('2026-12-17T10:01:00Z'))).toBe(false);
  });
  it('stops waiting after three minutes or without a request', () => {
    expect(shouldWaitForDeep(instant(), requested, at('2026-12-17T10:03:01Z'))).toBe(false);
    expect(shouldWaitForDeep(instant(), null, at('2026-12-17T10:01:00Z'))).toBe(false);
    expect(shouldWaitForDeep(instant(), 'junk', at('2026-12-17T10:01:00Z'))).toBe(false);
  });
});

describe('citesAny', () => {
  it('matches open verdicts that cite a retired decision', () => {
    const v = instant();
    expect(citesAny(v, new Set(['DEC-7']))).toBe(true);
    expect(citesAny(v, new Set(['DEC-3']))).toBe(false);
    expect(citesAny(null, new Set(['DEC-7']))).toBe(false);
  });

  it('skips verdicts that are already resolved', () => {
    const acked = acknowledgeVerdict(instant(), { by: 'acc-1', reason: 'Two-week spike', now });
    expect(citesAny(acked, new Set(['DEC-7']))).toBe(false);
  });
});

describe('deepVerdictStale', () => {
  const base = sampleToDecision(SAMPLE_DECISIONS[0], 'acc-1', now);
  const decision = (id: string, updatedAt: string, status: DecisionStatus = 'Active'): Decision => ({ ...base, id, status, updatedAt });
  // The Deep check ran at `now` (2026-12-17T10:00:00Z).
  const deep = (conflicts = [] as typeof dec7[]) =>
    nextDeepVerdict(null, { status: conflicts.length > 0 ? 'conflict' : 'clear', conflicts, textHash: 'h1', now, by: 'acc-1', summary: null });
  const before = '2026-12-16T10:00:00.000Z';
  const after = '2026-12-18T10:00:00.000Z';

  it('keeps a Deep check while the decisions it judged are unchanged', () => {
    expect(deepVerdictStale(deep(), [decision('DEC-7', before)], ['DEC-7'])).toBe(false);
    expect(deepVerdictStale(deep([dec7]), [decision('DEC-7', before)], ['DEC-7'])).toBe(false);
  });
  it('is stale when a decision it cites left Active or was deleted', () => {
    expect(deepVerdictStale(deep([dec7]), [decision('DEC-7', before, 'Revoked')], [])).toBe(true);
    expect(deepVerdictStale(deep([dec7]), [], [])).toBe(true);
  });
  it('checks every cited policy even when only the first still matches and timestamps coincide', () => {
    const first = decision('DEC-7', before);
    const second = decision('DEC-3', before);
    const stored = {
      ...deep([dec7, dec3]),
      judged: { 'DEC-7': decisionFingerprint(first), 'DEC-3': decisionFingerprint(second) },
    };
    const changed = { ...second, watchTerms: [], updatedAt: now.toISOString() };
    expect(deepVerdictStale(stored, [first, changed], ['DEC-7'])).toBe(true);
  });
  it('is stale when a decision that became Active or changed after the check now matches', () => {
    expect(deepVerdictStale(deep(), [decision('DEC-7', after)], ['DEC-7'])).toBe(true);
  });
  it('ignores a newer non-match and preserves legacy citations with no fingerprint', () => {
    expect(deepVerdictStale(deep(), [decision('DEC-7', after)], [])).toBe(false);
    expect(deepVerdictStale(deep([dec7]), [decision('DEC-7', after)], ['DEC-7'])).toBe(false);
    expect(deepVerdictStale(deep([dec7]), [decision('DEC-7', after)], [])).toBe(false);
  });
  it('only applies to stored Deep check verdicts', () => {
    expect(deepVerdictStale(null, [decision('DEC-7', after)], ['DEC-7'])).toBe(false);
    expect(deepVerdictStale(instant(), [decision('DEC-7', after)], ['DEC-7'])).toBe(false);
  });
  it('keeps a Deep check when a decision it judged was edited without changing what it rules out', () => {
    const judgedClear = (d: Decision) =>
      nextDeepVerdict(null, { status: 'clear', conflicts: [], textHash: 'h1', now, by: 'acc-1', summary: null, judged: { [d.id]: decisionFingerprint(d) } });
    const judgedVersion = decision('DEC-7', before);
    const reworded = { ...judgedVersion, rationale: 'A clearer reason.', reviewBy: '2028-01-01', updatedAt: after };
    expect(deepVerdictStale(judgedClear(judgedVersion), [reworded], ['DEC-7'])).toBe(false);
    const widened = { ...judgedVersion, watchTerms: [...judgedVersion.watchTerms, 'firestore'], updatedAt: after };
    expect(deepVerdictStale(judgedClear(judgedVersion), [widened], ['DEC-7'])).toBe(true);
  });
});

describe('decisionFingerprint', () => {
  const d = sampleToDecision(SAMPLE_DECISIONS[0], 'acc-1', now);
  it('changes with the statement, rejected alternatives or watch terms only', () => {
    const print = decisionFingerprint(d);
    expect(print).toMatch(/^[0-9a-f]{8}$/);
    expect(decisionFingerprint({ ...d, rationale: 'Other reason', tags: ['x'], reviewBy: '2030-01-01' })).toBe(print);
    expect(decisionFingerprint({ ...d, statement: `${d.statement} Except for tests.` })).not.toBe(print);
    expect(decisionFingerprint({ ...d, rejectedAlternatives: [...d.rejectedAlternatives, 'Oracle'] })).not.toBe(print);
    expect(decisionFingerprint({ ...d, watchTerms: [] })).not.toBe(print);
  });
});

describe('judged fingerprints on a stored verdict', () => {
  it('retains a cited policy when many other candidates precede it in the stored verdict', () => {
    const cited = { ...sampleToDecision(SAMPLE_DECISIONS[0], 'owner', now), id: 'DEC-90' };
    const judged = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`DEC-${i + 1}`, 'a1b2c3d4']));
    judged[cited.id] = decisionFingerprint(cited);
    const read = coerceVerdict({
      status: 'conflict', source: 'deep', checkedAt: now.toISOString(), judged,
      conflicts: [{ decisionId: cited.id, reason: 'Use integer amounts.' }],
    });
    expect(deepVerdictStale(read, [cited], [])).toBe(false);
    expect(deepVerdictStale(read, [{ ...cited, statement: 'Allow decimal amounts.' }], [])).toBe(true);
  });
  it('are saved with a Deep check and read back, dropping malformed entries', () => {
    const saved = nextDeepVerdict(null, { status: 'clear', conflicts: [], textHash: 'h1', now, by: null, summary: null, judged: { 'DEC-7': 'a1b2c3d4' } });
    expect(saved.judged).toEqual({ 'DEC-7': 'a1b2c3d4' });
    const read = coerceVerdict({ ...saved, judged: { 'DEC-7': 'a1b2c3d4', 'dec-3': '00ff00ff', 'NOT-1': 'a1b2c3d4', 'DEC-9': 42, 'DEC-5': 'zz' } });
    expect(read?.judged).toEqual({ 'DEC-7': 'a1b2c3d4', 'DEC-3': '00ff00ff' });
    expect(coerceVerdict({ ...saved, judged: undefined })?.judged).toBeUndefined();
  });
});
