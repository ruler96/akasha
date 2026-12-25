import type { ChunkKind, VerificationLanguage } from '@akasha/core';

type ChunkKindOutcome = { kind: ChunkKind; costUsd: number } | { reason: string };

type ChunkEdgeOutcome = { kind: ChunkKind; costUsd: number; edges: readonly unknown[] } | { reason: string };

export type ChunkKindJudgePort = { judge: ({ text }: { text: string }) => Promise<ChunkKindOutcome> };

export type ChunkEdgeExtractorPort = {
  extract: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<ChunkEdgeOutcome>;
};
