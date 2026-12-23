import { outputTemplateOf, OutputTextKey } from '@akasha/core';
import { MILLISECONDS_PER_SECOND } from '@akasha/client';
import { CLOCK_DIGITS, MINUTES_PER_HOUR, PROGRESS_INTERVAL_MILLISECONDS, PROGRESS_START_PHASE, SECONDS_PER_MINUTE } from './constants';

export enum ProgressUnit {
  Records = 'records',
  Batches = 'batches',
  Files = 'files',
  Pages = 'pages',
  Items = 'items',
}

export type ProgressState = {
  phase: OutputTextKey;
  phaseValues?: Record<string, string | number>;
  unit: ProgressUnit;
  done: number;
  total: number | null;
  alreadyDone: number;
};
export type ProgressReporter = { update: (state: ProgressState) => void };

export const SILENT_PROGRESS: ProgressReporter = { update: () => undefined };

const UNIT_KEY_BY_UNIT: Record<ProgressUnit, OutputTextKey> = {
  [ProgressUnit.Records]: OutputTextKey.ProgressUnitRecords,
  [ProgressUnit.Batches]: OutputTextKey.ProgressUnitBatches,
  [ProgressUnit.Files]: OutputTextKey.ProgressUnitFiles,
  [ProgressUnit.Pages]: OutputTextKey.ProgressUnitPages,
  [ProgressUnit.Items]: OutputTextKey.ProgressUnitItems,
};

const START_STATE: ProgressState = { phase: PROGRESS_START_PHASE, unit: ProgressUnit.Items, done: 0, total: null, alreadyDone: 0 };
const HOUR_SECONDS = SECONDS_PER_MINUTE * MINUTES_PER_HOUR;

function clockOf({ seconds }: { seconds: number }): string {
  const hours = Math.floor(seconds / HOUR_SECONDS);
  const minutes = Math.floor((seconds % HOUR_SECONDS) / SECONDS_PER_MINUTE);
  const restSeconds = seconds % SECONDS_PER_MINUTE;
  const clock = [minutes, restSeconds].map((part) => String(part).padStart(CLOCK_DIGITS, '0')).join(':');
  return hours > 0 ? `${hours}:${clock}` : clock;
}

function textOf({ key, locale, values }: { key: OutputTextKey; locale: string; values: Record<string, string | number> }): string {
  return outputTemplateOf({ key, locale, values }).text;
}

export function progressLineOf({
  label,
  state,
  elapsedMilliseconds,
  locale,
}: {
  label: string;
  state: ProgressState;
  elapsedMilliseconds: number;
  locale: string;
}): string {
  const elapsedSeconds = elapsedMilliseconds / MILLISECONDS_PER_SECOND;
  const doneThisRun = state.done - state.alreadyDone;
  const rate = elapsedSeconds > 0 ? doneThisRun / elapsedSeconds : 0;
  const unit = textOf({ key: UNIT_KEY_BY_UNIT[state.unit], locale, values: {} });
  const amount =
    state.total === null
      ? textOf({ key: OutputTextKey.ProgressAmountOpen, locale, values: { done: state.done, unit } })
      : textOf({ key: OutputTextKey.ProgressAmount, locale, values: { done: state.done, total: state.total, unit } });
  const secondsLeft = state.total === null || rate === 0 ? null : Math.max(0, Math.round((state.total - state.done) / rate));
  const timeLeft =
    secondsLeft === null
      ? textOf({ key: OutputTextKey.ProgressTimeUnknown, locale, values: {} })
      : textOf({ key: OutputTextKey.ProgressTimeLeft, locale, values: { clock: clockOf({ seconds: secondsLeft }) } });
  const phase = textOf({ key: state.phase, locale, values: state.phaseValues === undefined ? {} : state.phaseValues });
  return textOf({ key: OutputTextKey.ProgressLine, locale, values: { label, phase, amount, rate: Math.round(rate), timeLeft } });
}

export async function withProgress<Result>({
  label,
  locale,
  write,
  now,
  intervalMilliseconds,
  repeat,
  run,
}: {
  label: string;
  locale: string;
  write: (text: string) => void;
  now: () => number;
  intervalMilliseconds: number;
  repeat: Repeat;
  run: (progress: ProgressReporter) => Promise<Result>;
}): Promise<Result> {
  const startedAt = now();
  const holder = { state: START_STATE };
  const timer = repeat({
    milliseconds: intervalMilliseconds,
    run: () => {
      write(`${progressLineOf({ label, state: holder.state, elapsedMilliseconds: now() - startedAt, locale })}\n`);
    },
  });
  try {
    return await run({
      update: (state) => {
        holder.state = state;
      },
    });
  } finally {
    timer.cancel();
  }
}

export type Repeat = (wait: { milliseconds: number; run: () => void }) => { cancel: () => void };

export function runWithProgress<Result>({
  label,
  locale,
  run,
  clock,
  repeat,
}: {
  label: string;
  locale: string;
  run: (progress: ProgressReporter) => Promise<Result>;
  clock: () => number;
  repeat: Repeat;
}): Promise<Result> {
  return withProgress({
    label,
    locale,
    write: (text) => process.stderr.write(text),
    now: clock,
    intervalMilliseconds: PROGRESS_INTERVAL_MILLISECONDS,
    repeat,
    run,
  });
}
