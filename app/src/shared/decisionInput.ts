// Validates decision fields coming from the register form, the Rovo agent or an
// MCP client. Agent input is LLM-generated, so everything is checked and capped.

import { parseList } from './text';
import { normaliseDecisionId } from './verdict';

export interface DecisionDraft {
  title: string;
  statement: string;
  rationale: string;
  rejectedAlternatives: string[];
  watchTerms: string[];
  tags: string[];
  decidedOn: string | null;
  reviewBy: string | null;
  sourceUrls: string[];
  supersedesId: string | null;
}

export type DraftResult = { ok: true; draft: DecisionDraft } | { ok: false; error: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().replace(/\s+\n/g, '\n').slice(0, max) : '';
}

function date(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().slice(0, 10);
  return DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
}

function urls(value: unknown): string[] {
  return parseList(value, 5, 500).filter((u) => /^https?:\/\/\S+$/i.test(u));
}

export function normalizeDraft(raw: Record<string, unknown>): DraftResult {
  const title = text(raw.title, 120);
  const statement = text(raw.statement, 1000);
  if (title.length < 3) return { ok: false, error: 'A decision needs a title (3 to 120 characters).' };
  if (statement.length < 3) return { ok: false, error: 'A decision needs a statement: what was decided.' };

  const supersedesRaw = text(raw.supersedesId, 20);
  const supersedesId = supersedesRaw ? normaliseDecisionId(supersedesRaw) : null;
  if (supersedesRaw && !supersedesId) {
    return { ok: false, error: `"${supersedesRaw}" is not a decision id. Use the form DEC-7.` };
  }

  return {
    ok: true,
    draft: {
      title,
      statement,
      rationale: text(raw.rationale, 2000),
      rejectedAlternatives: parseList(raw.rejectedAlternatives, 10, 120),
      watchTerms: parseList(raw.watchTerms, 20, 60).map((t) => t.toLowerCase()),
      tags: parseList(raw.tags, 10, 40).map((t) => t.toLowerCase().replace(/\s+/g, '-')),
      decidedOn: date(raw.decidedOn),
      reviewBy: date(raw.reviewBy),
      sourceUrls: urls(raw.sourceUrls ?? raw.sourceUrl),
      supersedesId,
    },
  };
}
