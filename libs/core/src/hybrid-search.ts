export type RankedId = { id: string; score: number };

export type VectorCandidate = { id: string; vector: number[] };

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

function valueAt({ values, index }: { values: number[]; index: number }): number {
  const value = values[index];
  if (value === undefined) throw new Error('Index out of range');
  return value;
}

export function cosineSimilarity({ left, right }: { left: number[]; right: number[] }): number {
  if (left.length !== right.length) throw new Error('Vectors of different sizes');
  const dot = left.reduce((total, value, index) => total + value * valueAt({ values: right, index }), 0);
  const leftNorm = Math.sqrt(left.reduce((total, value) => total + value * value, 0));
  const rightNorm = Math.sqrt(right.reduce((total, value) => total + value * value, 0));
  if (leftNorm === 0 || rightNorm === 0) throw new Error('Zero vector has no direction');
  return dot / (leftNorm * rightNorm);
}

export function rankBySimilarity({
  queryVector,
  candidates,
  limit,
}: {
  queryVector: number[];
  candidates: VectorCandidate[];
  limit: number;
}): string[] {
  return candidates
    .map(({ id, vector }) => ({ id, similarity: cosineSimilarity({ left: queryVector, right: vector }) }))
    .sort((left, right) => right.similarity - left.similarity)
    .slice(0, limit)
    .map(({ id }) => id);
}
