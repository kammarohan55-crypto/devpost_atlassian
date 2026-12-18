import { describe, expect, it } from 'vitest';
import { describeEvent, parseAgentException } from './activity';

describe('describeEvent', () => {
  it('words each event for the decision timeline', () => {
    expect(describeEvent({ at: '2026-12-18T09:00:00.000Z', type: 'approved', by: 'a1' })).toEqual({
      date: '2026-12-18',
      text: 'Approved: now guards new work',
      issueKey: null,
    });
    expect(describeEvent({ at: '2026-12-18T09:00:00.000Z', type: 'flagged', by: null, issueKey: 'PLAT-1', note: 'Instant check' }))
      .toEqual({ date: '2026-12-18', text: 'Flagged a work item (Instant check)', issueKey: 'PLAT-1' });
  });

  it('quotes the reason of an exception', () => {
    const line = describeEvent({ at: '2026-12-18T09:00:00.000Z', type: 'acknowledged', by: 'a1', issueKey: 'PLAT-2', note: 'Prototype only' });
    expect(line.text).toBe('Exception accepted: "Prototype only"');
    expect(line.issueKey).toBe('PLAT-2');
  });

  it('labels exceptions accepted through an AI agent', () => {
    const line = describeEvent({ at: '2026-12-18T09:00:00.000Z', type: 'agent-exception', by: 'a1', note: 'Use MongoDB for the demo. Reason: throwaway spike' });
    expect(line.text).toBe('Exception accepted in an AI agent: Use MongoDB for the demo. Reason: throwaway spike');
  });

  it('keeps the note of a supersede', () => {
    expect(describeEvent({ at: '2026-12-18T09:00:00.000Z', type: 'superseded', by: null, note: 'Replaced by DEC-12' }).text).toBe(
      'Replaced by DEC-12',
    );
  });
});

describe('parseAgentException', () => {
  it('accepts a decision id, the change and the reason', () => {
    expect(parseAgentException({ decisionId: 'dec-7', change: ' Use MongoDB for analytics ', reason: 'Spike, deleted Friday' })).toEqual({
      ok: true,
      decisionId: 'DEC-7',
      workItemKey: null,
      note: 'Use MongoDB for analytics. Reason: Spike, deleted Friday',
    });
  });

  it('keeps a valid work item key and drops an invalid one', () => {
    const base = { decisionId: 'DEC-7', change: 'Use MongoDB', reason: 'Spike only' };
    expect(parseAgentException({ ...base, workItemKey: 'plat-12' })).toMatchObject({ ok: true, workItemKey: 'PLAT-12' });
    expect(parseAgentException({ ...base, workItemKey: 'not a key' })).toMatchObject({ ok: true, workItemKey: null });
  });

  it('needs a decision id, a change and a reason', () => {
    expect(parseAgentException({ decisionId: 'seven', change: 'x change', reason: 'because' })).toMatchObject({ ok: false });
    expect(parseAgentException({ decisionId: 'DEC-7', change: '', reason: 'because' })).toMatchObject({ ok: false });
    expect(parseAgentException({ decisionId: 'DEC-7', change: 'Use MongoDB', reason: ' ' })).toMatchObject({ ok: false });
  });

  it('caps long text', () => {
    const parsed = parseAgentException({ decisionId: 'DEC-7', change: 'c'.repeat(900), reason: 'r'.repeat(900) });
    expect(parsed.ok && parsed.note.length).toBeLessThanOrEqual(500);
  });
});
