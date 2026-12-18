// JQL built from decisions. Pure, so it is unit-tested.

import type { Decision } from './types';
import { conflictTerms } from './matcher';
import { normalize } from './text';

/** Words Jira's text search ignores. A term made only of these would find nothing. */
const JIRA_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'if', 'in', 'into', 'is', 'it', 'no', 'not',
  'of', 'on', 'or', 'such', 'that', 'the', 'their', 'then', 'there', 'these', 'they', 'this', 'to', 'was',
  'will', 'with',
]);

const MAX_PHRASES = 40;

/**
 * Search phrases for Jira's text search: one per rejected alternative or watch term of the
 * Active decisions. Only lower-case letters and digits survive, so nothing needs escaping
 * and no search operator (AND, OR, quotes, brackets) slips in. A two-word term is also
 * searched as one word, because the matcher treats "Mongo DB" and "mongodb" alike.
 */
export function mentionPhrases(decisions: Decision[], max = MAX_PHRASES): string[] {
  const phrases = new Set<string>();
  for (const decision of decisions) {
    if (decision.status !== 'Active') continue;
    for (const term of conflictTerms(decision)) {
      const parts = normalize(term).split(/[^a-z0-9]+/).filter(Boolean);
      // "C++" shrinks to "c", too short to search for. The instant check still matches it.
      if (parts.length === 0 || parts.every((p) => p.length < 2)) continue;
      if (parts.every((p) => JIRA_STOP_WORDS.has(p))) continue;
      phrases.add(parts.join(' '));
      if (parts.length === 2) phrases.add(parts.join(''));
    }
  }
  return [...phrases].slice(0, max);
}

/**
 * Open work items whose text may name a rejected alternative or a watch term. Jira's text
 * search matches the words and their stems, so it finds at least what the instant check
 * flags. It only narrows the candidates: the instant check then decides.
 */
export function mentionJql(decisions: Decision[]): string | null {
  const phrases = mentionPhrases(decisions);
  if (phrases.length === 0) return null;
  const clauses = phrases.map((phrase) => `text ~ "${phrase}"`).join(' OR ');
  return `statusCategory != Done AND (${clauses}) ORDER BY updated DESC`;
}
