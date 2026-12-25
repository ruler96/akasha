import type { ChunkKind } from '@akasha/core';

export type KindScore = { kind: ChunkKind; precision: number; recall: number; support: number };

export type ConfusionMatrix = Record<ChunkKind, Record<ChunkKind, number>>;

export type RegexVerdict = { excluded: boolean; injectionFlag: boolean };

export type InjectionAlarm = { flagged: number; realFlagged: number; missed: number };

export type SampleStageOutcome = { skipped: boolean; lost: boolean };
