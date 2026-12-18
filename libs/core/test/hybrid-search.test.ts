import { describe, expect, it } from 'vitest';
import { cosineSimilarity, rankBySimilarity, reciprocalRankFusion, vectorQueryOf } from '../src';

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

describe('cosine similarity', () => {
  it('is 1 for parallel vectors and 0 for orthogonal ones', () => {
    expect(cosineSimilarity({ left: [1, 2], right: [2, 4] })).toBeCloseTo(1);
    expect(cosineSimilarity({ left: [1, 0], right: [0, 3] })).toBeCloseTo(0);
  });

  it('refuses vectors of different sizes', () => {
    expect(() => cosineSimilarity({ left: [1, 2], right: [1] })).toThrow('Vectors of different sizes');
  });
});

describe('rank by similarity', () => {
  it('orders candidates by similarity to the query and keeps the limit', () => {
    const ranked = rankBySimilarity({
      queryVector: [1, 0],
      candidates: [
        { id: 'far', vector: [0, 1] },
        { id: 'near', vector: [1, 0.1] },
        { id: 'same', vector: [3, 0] },
      ],
      limit: 2,
    });
    expect(ranked).toEqual(['same', 'near']);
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
