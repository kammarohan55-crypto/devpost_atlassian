import { describe, expect, it } from 'vitest';
import { recheckText, type RecheckSummary } from './recheck';

const summary = (over: Partial<RecheckSummary> = {}): RecheckSummary => ({
  rechecked: 0,
  cleared: 0,
  flagged: 0,
  flaggedIds: [],
  failed: 0,
  ...over,
});

describe('recheckText', () => {
  it('says nothing when no work item was touched', () => {
    expect(recheckText(summary())).toBe('');
    expect(recheckText(undefined)).toBe('');
  });
  it('reports conflicts that cleared after decisions left Active', () => {
    expect(recheckText(summary({ rechecked: 3, cleared: 2, decisionIds: ['DEC-7'] }))).toBe(
      ' Rechecked 3 work items flagged against DEC-7: 2 no longer conflict.',
    );
    expect(recheckText(summary({ rechecked: 1, cleared: 1 }), 'them')).toBe(
      ' Rechecked 1 work item flagged against them: 1 no longer conflicts.',
    );
  });
  it('reports open work that already contradicts a new decision', () => {
    expect(recheckText(summary({ flagged: 2, flaggedIds: ['DEC-11'] }))).toBe(
      ' 2 open work items already contradict DEC-11 and are now flagged.',
    );
    expect(recheckText(summary({ flagged: 1, flaggedIds: ['DEC-5', 'DEC-7'] }))).toBe(
      ' 1 open work item already contradicts DEC-5, DEC-7 and is now flagged.',
    );
  });
  it('says when rechecked work still conflicts', () => {
    expect(recheckText(summary({ rechecked: 1, cleared: 0, decisionIds: ['DEC-7'] }))).toBe(
      ' Rechecked 1 work item flagged against DEC-7: it still conflicts.',
    );
    expect(recheckText(summary({ rechecked: 2, cleared: 0, decisionIds: ['DEC-7'] }))).toBe(
      ' Rechecked 2 work items flagged against DEC-7: they still conflict.',
    );
  });
  it('reports both, then work items it could not check', () => {
    expect(recheckText(summary({ rechecked: 1, cleared: 0, flagged: 1, flaggedIds: ['DEC-12'], failed: 1, decisionIds: ['DEC-7'] }))).toBe(
      ' Rechecked 1 work item flagged against DEC-7: it still conflicts.' +
        ' 1 open work item already contradicts DEC-12 and is now flagged.' +
        ' 1 work item could not be checked.',
    );
  });
  it('tolerates a summary from an older version without the new counts', () => {
    expect(recheckText({ rechecked: 2, cleared: 1, failed: 0 } as unknown as RecheckSummary)).toBe(
      ' Rechecked 2 work items flagged against it: 1 no longer conflicts.',
    );
  });
});
