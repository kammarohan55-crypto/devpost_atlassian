// A work item can show that a decision should change. Instead of only accepting an
// exception, a person proposes a revision: a new Proposed decision that supersedes the
// old one when a reviewer approves it. Conflicts become feedback on the decision.

import type { Decision } from './types';
import { parseList } from './text';

export interface RevisionInput {
  statement?: unknown;
  rationale?: unknown;
  rejectedAlternatives?: unknown;
  watchTerms?: unknown;
}

export type RevisionResult = { ok: true; raw: Record<string, unknown> } | { ok: false; error: string };

const REVISED = /\s*\(revised(?:\s+(\d+))?\)\s*$/i;
const MAX_TITLE = 120;

/** "Stay on PostgreSQL" becomes "Stay on PostgreSQL (revised)", then "(revised 2)". */
export function revisedTitle(title: string): string {
  const match = REVISED.exec(title);
  const base = title.replace(REVISED, '').trim();
  const next = match ? Number(match[1] ?? '1') + 1 : 1;
  const suffix = next === 1 ? ' (revised)' : ` (revised ${next})`;
  return `${base.slice(0, MAX_TITLE - suffix.length)}${suffix}`;
}

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((item, i) => item.toLowerCase() === b[i].toLowerCase());

/**
 * Builds the raw fields of a revision for createDecision. Fields the person did not
 * send keep the current decision's values; tags carry over unchanged.
 */
export function revisionDraft(current: Decision, input: RevisionInput, sourceUrl: string | null): RevisionResult {
  if (current.status !== 'Active') {
    return { ok: false, error: `${current.id} is ${current.status}. Only an Active decision can be revised.` };
  }
  const statement = typeof input.statement === 'string' ? input.statement.trim() : '';
  const rationale = typeof input.rationale === 'string' ? input.rationale.trim() : '';
  if (statement.length < 3) return { ok: false, error: 'Say what the decision should say now.' };
  if (rationale.length < 10) return { ok: false, error: 'Say why the decision should change (one sentence is enough).' };

  const rejected = input.rejectedAlternatives === undefined ? current.rejectedAlternatives : parseList(input.rejectedAlternatives, 10, 120);
  const watch = input.watchTerms === undefined ? current.watchTerms : parseList(input.watchTerms, 20, 60).map((t) => t.toLowerCase());
  const unchanged =
    statement === current.statement.trim() &&
    sameList(rejected, current.rejectedAlternatives) &&
    sameList(watch, current.watchTerms);
  if (unchanged) {
    return { ok: false, error: 'Change the statement, the rejected alternatives or the watch terms first.' };
  }

  const sources = [...current.sourceUrls.filter((u) => u !== sourceUrl), ...(sourceUrl ? [sourceUrl] : [])].slice(-5);
  return {
    ok: true,
    raw: {
      title: revisedTitle(current.title),
      statement,
      rationale,
      rejectedAlternatives: rejected,
      watchTerms: watch,
      tags: current.tags,
      decidedOn: null,
      reviewBy: null,
      sourceUrls: sources,
      supersedesId: current.id,
    },
  };
}
