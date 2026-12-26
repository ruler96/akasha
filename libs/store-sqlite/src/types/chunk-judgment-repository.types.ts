import type { ChunkJudgment, ChunkJudgmentTally } from '@akasha/core';

export type ChunkJudgmentRow = Omit<ChunkJudgment, 'injectionSignal'> & { injectionSignal: number };

export type ChunkJudgmentTallyRow = Omit<ChunkJudgmentTally, 'injectionSignal'> & { injectionSignal: number };
