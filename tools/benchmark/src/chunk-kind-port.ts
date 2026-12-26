import type { ChunkEdgeExtractor, ChunkKindJudge } from '@akasha/core';

export type ChunkKindJudgePort = Pick<ChunkKindJudge, 'judge'>;

export type ChunkEdgeExtractorPort = Pick<ChunkEdgeExtractor, 'extract'>;
