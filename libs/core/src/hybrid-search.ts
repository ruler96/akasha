import type { RankedId } from './types/hybrid-search.types';

export function reciprocalRankFusion({ rankings, constant }: { rankings: string[][]; constant: number }): RankedId[] {
  const scores = rankings.reduce<Map<string, number>>((totals, ranking) => {
    ranking.forEach((id, index) => {
      const current = totals.get(id);
      totals.set(id, (current === undefined ? 0 : current) + 1 / (constant + index + 1));
    });
    return totals;
  }, new Map());
  return [...scores].map(([id, score]) => ({ id, score })).sort((left, right) => right.score - left.score);
}
