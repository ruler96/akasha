import { winningJudgmentOf } from './chunk-judgment';
import type { ChunkJudgmentRepository } from './chunk-judgment-port';
import type { ChunkJudgment, ChunkJudgmentKey, ChunkJudgmentTally } from './types/chunk-judgment.types';
import { memoryWriteOperationOf } from './unit-of-work';

function keyTextOf({ key }: { key: ChunkJudgmentKey }): string {
  return [key.sourceId, key.windowIndex, key.windowSha256, key.promptVersion, key.stage].join('|');
}

function chunkTextOf({ judgment }: { judgment: ChunkJudgment }): string {
  return [judgment.sourceId, judgment.windowIndex, judgment.windowSha256].join('|');
}

function talliesOf({ judgments }: { judgments: ChunkJudgment[] }): ChunkJudgmentTally[] {
  const chunkTexts = [...new Set(judgments.map((judgment) => chunkTextOf({ judgment })))];
  const winners = chunkTexts
    .map((chunkText) => winningJudgmentOf({ judgments: judgments.filter((judgment) => chunkTextOf({ judgment }) === chunkText) }))
    .filter((winner): winner is ChunkJudgment => winner !== null);
  return winners.reduce<ChunkJudgmentTally[]>((tallies, winner) => {
    const existing = tallies.find((tally) => tally.kind === winner.kind && tally.injectionSignal === winner.injectionSignal);
    if (existing === undefined) return [...tallies, { kind: winner.kind, injectionSignal: winner.injectionSignal, count: 1 }];
    return tallies.map((tally) => (tally === existing ? { ...tally, count: tally.count + 1 } : tally));
  }, []);
}

const NO_ORIGINS_IN_MEMORY_MESSAGE = 'The memory store keeps no edge origins, so it cannot list the judgments without one';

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
    countWinningByKind: async () => talliesOf({ judgments: [...stored.values()] }),
    unoriginedFullKeys: async () => {
      throw new Error(NO_ORIGINS_IN_MEMORY_MESSAGE);
    },
    deleteOperation: (key) => {
      const removed = stored.get(keyTextOf({ key }));
      return memoryWriteOperationOf({
        apply: () => {
          stored.delete(keyTextOf({ key }));
        },
        revert: () => {
          if (removed !== undefined) stored.set(keyTextOf({ key }), removed);
        },
      });
    },
  };
}
