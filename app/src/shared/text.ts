// Small text helpers shared by the matcher, the verdict logic and input parsing.

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'our', 'are', 'was', 'were',
  'should', 'would', 'could', 'can', 'will', 'what', 'have', 'has', 'had', 'not', 'but',
  'all', 'any', 'use', 'using', 'about', 'than', 'then', 'them', 'they', 'you', 'your',
  'add', 'new', 'make', 'need', 'needs', 'want', 'when', 'where', 'which', 'who', 'how',
  'its', 'also', 'just', 'some', 'more', 'most', 'other', 'only', 'over', 'such', 'very',
]);

/** Lower-cases and strips accents so "Café" and "cafe" compare equal. */
export function normalize(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/** Distinct content words of three or more letters. */
export function tokenize(text: string): string[] {
  const words = normalize(text).split(/[^a-z0-9]+/);
  return [...new Set(words.filter((w) => w.length >= 3 && !STOP_WORDS.has(w)))];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termPattern(term: string): RegExp | null {
  const literal = normalize(term).trim();
  const parts = literal.split(/[^a-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return null;
  // "C++" or "C#" would shrink to the letter "c" and match "plan C": keep such terms literal.
  if (parts.every((p) => p.length < 2) && /[^a-z0-9\s]/.test(literal)) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(literal)}(?![a-z0-9+#])`);
  }
  // "mongo db", "mongo-db" and "mongodb" all match the term "Mongo DB".
  const body = parts.map(escapeRegExp).join('[^a-z0-9]*');
  return new RegExp(`(^|[^a-z0-9])${body}($|[^a-z0-9])`);
}

/**
 * Returns the first term that appears in the text as whole words, or null.
 * "mongo" matches "Mongo cluster" but not "mongoose".
 */
export function findTerm(text: string, terms: string[]): string | null {
  const haystack = normalize(text);
  for (const term of terms) {
    const pattern = termPattern(term);
    if (pattern && pattern.test(haystack)) return term;
  }
  return null;
}

/** FNV-1a hash of the normalised text, used to notice when a work item changed. */
export function hashText(text: string): string {
  const input = normalize(text).replace(/\s+/g, ' ').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Accepts a list as an array or as text separated by commas, semicolons or new lines.
 * Returns distinct, trimmed, non-empty items.
 */
export function parseList(raw: unknown, maxItems = 20, maxLength = 120): string[] {
  let items: unknown[] = [];
  if (Array.isArray(raw)) items = raw;
  else if (typeof raw === 'string') {
    const text = raw.trim();
    if (text.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (Array.isArray(parsed)) items = parsed;
      } catch {
        // Not JSON: split as plain text below.
      }
    }
    if (items.length === 0) items = text.split(/[,;\n]/);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const value = item.trim().replace(/\s+/g, ' ').slice(0, maxLength);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Number part of a decision id, for sorting: "DEC-12" -> 12. */
export function decisionNumber(id: string): number {
  const match = /^DEC-(\d+)$/.exec(id);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
