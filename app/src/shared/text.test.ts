import { describe, expect, it } from 'vitest';
import { decisionNumber, findTerm, hashText, parseList } from './text';

describe('findTerm', () => {
  it('matches whole words, case-insensitively', () => {
    expect(findTerm('Move the session store to MongoDB', ['MongoDB'])).toBe('MongoDB');
    expect(findTerm('use a Mongo cluster', ['mongo'])).toBe('mongo');
  });
  it('does not match inside longer words', () => {
    expect(findTerm('add mongoose models', ['mongo'])).toBeNull();
    expect(findTerm('the panel layout', ['pan'])).toBeNull();
  });
  it('treats spaces, hyphens and no separator alike inside a term', () => {
    expect(findTerm('run kubectl-apply by hand', ['kubectl apply'])).toBe('kubectl apply');
    expect(findTerm('a mongodb replica set', ['Mongo DB'])).toBe('Mongo DB');
  });
  it('keeps the symbols of short terms such as C++ and C#', () => {
    expect(findTerm('Fall back to plan C for the rollout', ['C++', 'C#'])).toBeNull();
    expect(findTerm('Rewrite the parser in C++', ['C++'])).toBe('C++');
    expect(findTerm('a C# worker service', ['C#'])).toBe('C#');
    expect(findTerm('Rewrite the parser in C', ['C++'])).toBeNull();
  });
  it('returns the first matching term', () => {
    expect(findTerm('GraphQL gateway', ['gRPC', 'GraphQL'])).toBe('GraphQL');
  });
});

describe('parseList', () => {
  it('splits text on commas, semicolons and new lines', () => {
    expect(parseList('MongoDB, DynamoDB;Cassandra\nCouchDB')).toEqual(['MongoDB', 'DynamoDB', 'Cassandra', 'CouchDB']);
  });
  it('accepts arrays and JSON arrays, and removes duplicates', () => {
    expect(parseList(['a', 'A', ' b '])).toEqual(['a', 'b']);
    expect(parseList('["x","y"]')).toEqual(['x', 'y']);
  });
  it('caps the number and length of items', () => {
    expect(parseList('a,b,c', 2)).toEqual(['a', 'b']);
    expect(parseList('abcdef', 5, 3)).toEqual(['abc']);
  });
  it('ignores anything that is not a string or list', () => {
    expect(parseList(42)).toEqual([]);
  });
});

describe('hashText', () => {
  it('is stable and ignores case and spacing', () => {
    expect(hashText('Move  to MongoDB')).toBe(hashText('move to mongodb'));
    expect(hashText('a')).not.toBe(hashText('b'));
  });
});

describe('decisionNumber', () => {
  it('sorts ids numerically', () => {
    expect(['DEC-10', 'DEC-2', 'DEC-1'].sort((a, b) => decisionNumber(a) - decisionNumber(b))).toEqual([
      'DEC-1',
      'DEC-2',
      'DEC-10',
    ]);
  });
});
