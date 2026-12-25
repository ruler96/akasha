import type { WriteOperation } from './unit-of-work';
import { ChunkKind, isChunkKindIgnored } from './chunk-kind';
import { JUDGED_CHUNK_KINDS } from './constants';

export enum ChunkJudgmentStage {
  Sample = 'sample',
  Full = 'full',
}

export type ChunkJudgment = {
  sourceId: string;
  windowIndex: number;
  windowSha256: string;
  kind: ChunkKind;
  injectionSignal: boolean;
  stage: ChunkJudgmentStage;
  model: string;
  promptVersion: string;
  judgedAt: string;
};

export type ChunkJudgmentKey = Pick<ChunkJudgment, 'sourceId' | 'windowIndex' | 'windowSha256' | 'promptVersion' | 'stage'>;

export type ChunkJudgmentTally = { kind: ChunkKind; injectionSignal: boolean; count: number };

export type ChunkJudgmentRepository = {
  find: (key: ChunkJudgmentKey) => Promise<ChunkJudgment | null>;
  saveOperation: (judgment: ChunkJudgment) => WriteOperation;
  countWinningByKind: () => Promise<ChunkJudgmentTally[]>;
  unoriginedFullKeys: ({ sourceId, promptVersion }: { sourceId: string; promptVersion: string }) => Promise<ChunkJudgmentKey[]>;
  deleteOperation: (key: ChunkJudgmentKey) => WriteOperation;
};

export enum KindVisibility {
  Visible = 'visible',
  Ignored = 'ignored',
}

export type KindVisibilityCounts = Record<KindVisibility, number>;

export function effectiveKindsOf({ judgment }: { judgment: Pick<ChunkJudgment, 'kind' | 'injectionSignal'> }): ChunkKind[] {
  if (judgment.injectionSignal) return [judgment.kind, ChunkKind.ManipulationAttempt];
  return [judgment.kind];
}

export function winningJudgmentOf({ judgments }: { judgments: ChunkJudgment[] }): ChunkJudgment | null {
  const full = judgments.find((judgment) => judgment.stage === ChunkJudgmentStage.Full);
  if (full !== undefined) return full;
  const sample = judgments.find((judgment) => judgment.stage === ChunkJudgmentStage.Sample);
  return sample === undefined ? null : sample;
}

export function judgedKindCountsOf({
  tallies,
  ignoredKinds,
}: {
  tallies: ChunkJudgmentTally[];
  ignoredKinds: ChunkKind[];
}): Record<ChunkKind, KindVisibilityCounts> {
  const empty = Object.fromEntries(
    JUDGED_CHUNK_KINDS.map((kind) => [kind, { [KindVisibility.Visible]: 0, [KindVisibility.Ignored]: 0 }]),
  ) as Record<ChunkKind, KindVisibilityCounts>;
  return tallies.reduce((counts, tally) => {
    const hidden = effectiveKindsOf({ judgment: tally }).some((kind) => isChunkKindIgnored({ kind, ignoredKinds }));
    const visibility = hidden ? KindVisibility.Ignored : KindVisibility.Visible;
    return { ...counts, [tally.kind]: { ...counts[tally.kind], [visibility]: counts[tally.kind][visibility] + tally.count } };
  }, empty);
}
