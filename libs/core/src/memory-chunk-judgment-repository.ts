import type { ChunkJudgment, ChunkJudgmentKey, ChunkJudgmentRepository } from './chunk-judgment';
import { memoryWriteOperationOf } from './unit-of-work';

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
    saveOperation: (judgment) =>
      memoryWriteOperationOf({
        apply: () => {
          if (!stored.has(keyTextOf({ key: judgment }))) stored.set(keyTextOf({ key: judgment }), judgment);
        },
        revert: () => {
          stored.delete(keyTextOf({ key: judgment }));
        },
      }),
  };
}
