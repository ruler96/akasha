import { describe, expect, it } from 'vitest';
import { fuseRankings, goldRankOf, recallAt, reciprocalRankOf, summarizeQuestions } from './metrics';

describe('ranking metrics', () => {
  it('finds the first gold source in the ranking', () => {
    expect(goldRankOf({ ranking: ['a', 'b', 'c'], gold: ['c', 'b'] })).toBe(2);
    expect(goldRankOf({ ranking: ['a'], gold: ['z'] })).toBeNull();
  });

  it('computes recall at a cut-off as the share of gold sources inside it', () => {
    expect(recallAt({ ranking: ['a', 'b', 'c'], gold: ['a', 'c'], cutoff: 2 })).toBe(0.5);
    expect(recallAt({ ranking: ['a', 'b', 'c'], gold: ['a', 'c'], cutoff: 3 })).toBe(1);
  });

  it('computes the reciprocal rank of the first gold source and zero when it is missing', () => {
    expect(reciprocalRankOf({ ranking: ['a', 'b'], gold: ['b'] })).toBe(0.5);
    expect(reciprocalRankOf({ ranking: ['a'], gold: ['z'] })).toBe(0);
  });

  it('averages questions into recall per cut-off and the mean reciprocal rank', () => {
    const metrics = summarizeQuestions({
      questions: [
        { ranking: ['a'], gold: ['a'] },
        { ranking: ['x', 'y'], gold: ['z'] },
      ],
    });
    expect(metrics.questions).toBe(2);
    expect(metrics.recalls.map(({ recall }) => recall)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(metrics.meanReciprocalRank).toBe(0.5);
  });

  it('fuses rankings so that sources found by several queries rise', () => {
    expect(
      fuseRankings({
        rankings: [
          ['a', 'b'],
          ['b', 'c'],
        ],
      }),
    ).toEqual(['b', 'a', 'c']);
    expect(fuseRankings({ rankings: [['a', 'b']] })).toEqual(['a', 'b']);
    expect(fuseRankings({ rankings: [] })).toEqual([]);
  });
});
