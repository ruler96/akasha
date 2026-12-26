import type { ChunkJudgment, ChunkJudgmentKey, ChunkJudgmentTally } from './types/chunk-judgment.types';
import type { WriteOperation } from './types/unit-of-work.types';

export type ChunkJudgmentRepository = {
  find: (key: ChunkJudgmentKey) => Promise<ChunkJudgment | null>;
  saveOperation: (judgment: ChunkJudgment) => WriteOperation;
  countWinningByKind: () => Promise<ChunkJudgmentTally[]>;
  unoriginedFullKeys: ({ sourceId, promptVersion }: { sourceId: string; promptVersion: string }) => Promise<ChunkJudgmentKey[]>;
  deleteOperation: (key: ChunkJudgmentKey) => WriteOperation;
};
