// Deterministic matching between work and decisions. No AI: the same text
// always gives the same answer, so it is safe to run on every work item.

import type { Decision } from './types';
import { findTerm, tokenize } from './text';

export interface LikelyMatch {
  decision: Decision;
  matchedTerm: string;
}

export interface RelatedMatch {
  decision: Decision;
  score: number;
}

export interface InstantResult {
  likely: LikelyMatch[];
  related: RelatedMatch[];
}

/** Words that signal a conflict: what the decision rejected plus its watch terms. */
export function conflictTerms(decision: Decision): string[] {
  return [...decision.rejectedAlternatives, ...decision.watchTerms];
}

function score(decision: Decision, tokens: string[]): number {
  const tags = new Set(decision.tags.flatMap((t) => tokenize(t)));
  const title = new Set(tokenize(decision.title));
  const body = new Set(
    tokenize(
      [decision.statement, decision.rationale, ...decision.rejectedAlternatives, ...decision.watchTerms].join(' '),
    ),
  );
  let total = 0;
  for (const token of tokens) {
    if (tags.has(token)) total += 3;
    if (title.has(token)) total += 2;
    if (body.has(token)) total += 1;
  }
  return total;
}

/** Keyword search over decisions of any status, best match first. Exact ids win. */
export function searchDecisions(query: string, decisions: Decision[], limit = 5): Decision[] {
  const ids = new Set((query.toUpperCase().match(/DEC-\d+/g) ?? []).map((id) => id.trim()));
  const exact = decisions.filter((d) => ids.has(d.id));
  const tokens = tokenize(query);
  const ranked = decisions
    .filter((d) => !ids.has(d.id))
    .map((decision) => ({
      decision,
      score: score(decision, tokens) + (findTerm(query, conflictTerms(decision)) ? 3 : 0),
    }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((hit) => hit.decision);
  return [...exact, ...ranked].slice(0, limit);
}

/**
 * The instant check. Only Active decisions count.
 * - likely: the text names something the decision rejected (or one of its watch terms)
 * - related: same topic (tags, title or body words), no rejected option named
 */
export function instantCheck(
  text: string,
  decisions: Decision[],
  options: { dismissed?: string[]; relatedLimit?: number; minRelatedScore?: number } = {},
): InstantResult {
  const dismissed = new Set(options.dismissed ?? []);
  const relatedLimit = options.relatedLimit ?? 3;
  const minRelatedScore = options.minRelatedScore ?? 3;
  const tokens = tokenize(text);

  const likely: LikelyMatch[] = [];
  const related: RelatedMatch[] = [];
  for (const decision of decisions) {
    if (decision.status !== 'Active') continue;
    const matchedTerm = dismissed.has(decision.id) ? null : findTerm(text, conflictTerms(decision));
    if (matchedTerm) {
      likely.push({ decision, matchedTerm });
      continue;
    }
    const s = score(decision, tokens);
    if (s >= minRelatedScore) related.push({ decision, score: s });
  }
  related.sort((a, b) => b.score - a.score);
  return { likely, related: related.slice(0, relatedLimit) };
}

/** One-line reason for a likely conflict, shown in Jira and returned to agents. */
export function likelyReason(match: LikelyMatch): string {
  const rejected = match.decision.rejectedAlternatives.some(
    (alt) => alt.toLowerCase() === match.matchedTerm.toLowerCase(),
  );
  return rejected
    ? `Mentions "${match.matchedTerm}", which ${match.decision.id} rejected.`
    : `Mentions "${match.matchedTerm}", a warning sign for ${match.decision.id} (${match.decision.title}).`;
}
