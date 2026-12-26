import { type ChunkJudgmentRepository, type RehearsalRepository } from '@akasha/core';

export type ReadOnlyBrain = {
  rehearsal: RehearsalRepository;
  judgments: ChunkJudgmentRepository;
  close: () => void;
};
