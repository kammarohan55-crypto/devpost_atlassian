// A decision's activity: the timeline in the register, and exceptions that people accept
// through an AI agent (a coding agent over MCP, or Rovo chat).

import type { DecisionEvent } from './types';
import { normaliseDecisionId, resolveIssueKey } from './verdict';

export interface ActivityLine {
  date: string; // YYYY-MM-DD
  text: string;
  issueKey: string | null;
}

const withNote = (text: string, note: string | undefined, wrap: (n: string) => string) => (note ? `${text}${wrap(note)}` : text);

/** One line of a decision's timeline. The work item key is returned apart so the UI can link it. */
export function describeEvent(event: DecisionEvent): ActivityLine {
  const note = typeof event.note === 'string' && event.note.trim() ? event.note.trim() : undefined;
  const texts: Record<DecisionEvent['type'], () => string> = {
    created: () => 'Recorded',
    proposed: () => 'Proposed for review',
    approved: () => 'Approved: now guards new work',
    edited: () => 'Edited',
    superseded: () => note ?? 'Superseded',
    revoked: () => 'Revoked',
    flagged: () => withNote('Flagged a work item', note, (n) => ` (${n})`),
    acknowledged: () => withNote('Exception accepted', note, (n) => `: "${n}"`),
    dismissed: () => withNote('Marked not a conflict', note, (n) => ` (${n})`),
    'change-proposed': () => note ?? 'Change proposed',
    'agent-exception': () => withNote('Exception accepted in an AI agent', note, (n) => `: ${n}`),
  };
  const text = (texts[event.type] ?? (() => String(event.type)))();
  return { date: String(event.at ?? '').slice(0, 10), text, issueKey: event.issueKey ?? null };
}

const MAX_CHANGE = 250;
const MAX_REASON = 240;

const cleanText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').slice(0, max) : '';

export type AgentExceptionInput =
  | { ok: true; decisionId: string; workItemKey: string | null; note: string }
  | { ok: false; error: string };

/**
 * Validates `record-exception`: an LLM writes these inputs, so the decision id and the
 * work item key must look real, and the texts are trimmed and capped.
 */
export function parseAgentException(raw: Record<string, unknown>): AgentExceptionInput {
  const decisionId = normaliseDecisionId(raw.decisionId);
  if (!decisionId) return { ok: false, error: 'decisionId must look like DEC-7.' };
  const change = cleanText(raw.change, MAX_CHANGE);
  if (change.length < 3) return { ok: false, error: 'Describe the change that goes ahead despite the decision.' };
  const reason = cleanText(raw.reason, MAX_REASON);
  if (reason.length < 3) return { ok: false, error: "Give the user's reason for the exception, in their words." };
  return { ok: true, decisionId, workItemKey: resolveIssueKey(raw.workItemKey, null), note: `${change}. Reason: ${reason}` };
}
