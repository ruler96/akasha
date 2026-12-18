import { describe, expect, it } from 'vitest';
import { normalizedQueryOf, reciprocalRankFusion, vectorQueryOf } from '../src';

describe('reciprocal rank fusion', () => {
  it('scores an id by the sum of 1 over its rank plus the constant in every ranking', () => {
    const fused = reciprocalRankFusion({
      rankings: [
        ['a', 'b', 'c'],
        ['b', 'a'],
      ],
      constant: 60,
    });
    expect(fused.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(fused[0]?.score).toBeCloseTo(1 / 61 + 1 / 62);
    expect(fused[1]?.score).toBeCloseTo(1 / 62 + 1 / 61);
  });

  it('keeps an id found by one ranking only', () => {
    const fused = reciprocalRankFusion({ rankings: [['a'], ['b']], constant: 60 });
    expect(fused.map(({ id }) => id).sort()).toEqual(['a', 'b']);
  });

  it('returns nothing for no rankings', () => {
    expect(reciprocalRankFusion({ rankings: [], constant: 60 })).toEqual([]);
  });
});

describe('vectorQueryOf', () => {
  it('embeds the question when one is given', () => {
    expect(vectorQueryOf({ question: 'Who renewed the vendor contract?', terms: ['vendor', 'renewal'] })).toBe(
      'Who renewed the vendor contract?',
    );
  });

  it('embeds the raw terms joined as the agent wrote them when no question is given', () => {
    expect(vectorQueryOf({ question: undefined, terms: ['Vendor,', 'renewal'] })).toBe('Vendor, renewal');
  });
});

describe('normalizedQueryOf', () => {
  it('folds case, accents, punctuation and spacing into one key', () => {
    expect(normalizedQueryOf({ query: '  Quem  renovou o contrato da Vendor?' })).toBe(
      normalizedQueryOf({ query: 'quem renovou o CONTRATO da vendor' }),
    );
    expect(normalizedQueryOf({ query: 'Renovação' })).toBe('renovacao');
  });
});
