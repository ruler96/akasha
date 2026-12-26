import { MoveOutcome, type ChainSource } from '@akasha/core';

export type MoveResult = { requested: string; outcome: MoveOutcome; sourceId: string | null; reason: string | null };

export type Located = { sourceId: string; boxId: number };

export type Plan = { requested: string; chain: ChainSource[] };
