import type { ChunkJudgment, ChunkJudgmentKey, ChunkJudgmentRepository } from './chunk-judgment';

function keyTextOf({ key }: { key: ChunkJudgmentKey }): string {
  return [key.sourceId, key.windowIndex, key.windowSha256, key.promptVersion, key.stage].join('|');
}

export function memoryChunkJudgmentRepository(): ChunkJudgmentRepository {
  const stored = new Map<string, ChunkJudgment>();
  return {
    find: async (key) => {
      const judgment = stored.get(keyTextOf({ key }));
      return judgment === undefined ? null : judgment;
    },
    save: async (judgment) => {
      stored.set(keyTextOf({ key: judgment }), judgment);
    },
  };
}
