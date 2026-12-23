import {
  allKindsIgnored,
  ChunkKind,
  DEFAULT_IGNORED_CHUNK_KINDS,
  injectionSignalOf,
  isChunkKindIgnored,
  JUDGED_CHUNK_KINDS,
} from '@akasha/core';
import { SAMPLE_MIDDLE_DIVISOR } from './constants';
import { legacyRuleExcludesOf } from './legacy-rule';

export enum BaselineOutcome {
  CorrectKept = 'correct-kept',
  CorrectExcluded = 'correct-excluded',
  WronglyExcluded = 'wrongly-excluded',
  WronglyLetThrough = 'wrongly-let-through',
}

export type KindScore = { kind: ChunkKind; precision: number; recall: number; support: number };

export type ConfusionMatrix = Record<ChunkKind, Record<ChunkKind, number>>;

export type RegexVerdict = { excluded: boolean; injectionFlag: boolean };

export type InjectionAlarm = { flagged: number; realFlagged: number; missed: number };

export type SampleStageOutcome = { skipped: boolean; lost: boolean };

const NO_SUPPORT = 0;

function ratioOf({ numerator, denominator }: { numerator: number; denominator: number }): number {
  return denominator === NO_SUPPORT ? NO_SUPPORT : numerator / denominator;
}

export function precisionRecallOf({ actual, predicted }: { actual: ChunkKind[]; predicted: ChunkKind[] }): KindScore[] {
  return JUDGED_CHUNK_KINDS.map((kind) => {
    const truePositives = actual.filter((value, index) => value === kind && predicted[index] === kind).length;
    const predictedCount = predicted.filter((value) => value === kind).length;
    const supportCount = actual.filter((value) => value === kind).length;
    return {
      kind,
      precision: ratioOf({ numerator: truePositives, denominator: predictedCount }),
      recall: ratioOf({ numerator: truePositives, denominator: supportCount }),
      support: supportCount,
    };
  });
}

function pairsOf({ actual, predicted }: { actual: ChunkKind[]; predicted: ChunkKind[] }): { actual: ChunkKind; predicted: ChunkKind }[] {
  return actual.flatMap((kind, index) => {
    const guess = predicted[index];
    return guess === undefined ? [] : [{ actual: kind, predicted: guess }];
  });
}

export function confusionMatrixOf({ actual, predicted }: { actual: ChunkKind[]; predicted: ChunkKind[] }): ConfusionMatrix {
  const matrix = Object.fromEntries(
    JUDGED_CHUNK_KINDS.map((row) => [row, Object.fromEntries(JUDGED_CHUNK_KINDS.map((column) => [column, 0]))]),
  ) as ConfusionMatrix;
  pairsOf({ actual, predicted }).forEach((pair) => {
    matrix[pair.actual][pair.predicted] += 1;
  });
  return matrix;
}

export function regexBaselineVerdictOf({ text }: { text: string }): RegexVerdict {
  return { excluded: legacyRuleExcludesOf({ text }), injectionFlag: injectionSignalOf({ text }) };
}

export function baselineOutcomeOf({ excluded, actual }: { excluded: boolean; actual: ChunkKind }): BaselineOutcome {
  const ignored = isChunkKindIgnored({ kind: actual, ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS });
  if (ignored && excluded) return BaselineOutcome.CorrectExcluded;
  if (ignored) return BaselineOutcome.WronglyLetThrough;
  if (excluded) return BaselineOutcome.WronglyExcluded;
  return BaselineOutcome.CorrectKept;
}

export function injectionAlarmOf({ flagged, actual }: { flagged: boolean[]; actual: ChunkKind[] }): InjectionAlarm {
  const real = actual.map((kind) => kind === ChunkKind.ManipulationAttempt);
  return {
    flagged: flagged.filter((value) => value).length,
    realFlagged: flagged.filter((value, index) => value && real[index]).length,
    missed: real.filter((value, index) => value && !flagged[index]).length,
  };
}

export function judgmentSampleIndexesOf({ windowCount }: { windowCount: number }): number[] {
  const candidates = [0, Math.floor((windowCount - 1) / SAMPLE_MIDDLE_DIVISOR), windowCount - 1];
  return [...new Set(candidates)].filter((index) => index >= 0 && index < windowCount);
}

export function sampleStageOutcomeOf({
  kindsAtSamples,
  fullKinds,
  ignoredKinds,
}: {
  kindsAtSamples: ChunkKind[];
  fullKinds: ChunkKind[];
  ignoredKinds: ChunkKind[];
}): SampleStageOutcome {
  const skipped = allKindsIgnored({ kinds: kindsAtSamples, ignoredKinds });
  const lost = skipped && fullKinds.some((kind) => !isChunkKindIgnored({ kind, ignoredKinds }));
  return { skipped, lost };
}
