import { MILLISECONDS_PER_SECOND } from '@akasha/client';
import { CLOCK_DIGITS, MINUTES_PER_HOUR, PROGRESS_INTERVAL_MILLISECONDS, PROGRESS_START_PHASE, SECONDS_PER_MINUTE } from './constants';

export enum ProgressUnit {
  Records = 'records',
  Batches = 'batches',
  Files = 'files',
  Pages = 'pages',
  Items = 'items',
}

export type ProgressState = { phase: string; unit: ProgressUnit; done: number; total: number | null; alreadyDone: number };
export type ProgressReporter = { update: (state: ProgressState) => void };

export const SILENT_PROGRESS: ProgressReporter = { update: () => undefined };

const START_STATE: ProgressState = { phase: PROGRESS_START_PHASE, unit: ProgressUnit.Items, done: 0, total: null, alreadyDone: 0 };
const HOUR_SECONDS = SECONDS_PER_MINUTE * MINUTES_PER_HOUR;

function clockOf({ seconds }: { seconds: number }): string {
  const hours = Math.floor(seconds / HOUR_SECONDS);
  const minutes = Math.floor((seconds % HOUR_SECONDS) / SECONDS_PER_MINUTE);
  const restSeconds = seconds % SECONDS_PER_MINUTE;
  const clock = [minutes, restSeconds].map((part) => String(part).padStart(CLOCK_DIGITS, '0')).join(':');
  return hours > 0 ? `${hours}:${clock}` : clock;
}

export function progressLineOf({
  label,
  state,
  elapsedMilliseconds,
}: {
  label: string;
  state: ProgressState;
  elapsedMilliseconds: number;
}): string {
  const elapsedSeconds = elapsedMilliseconds / MILLISECONDS_PER_SECOND;
  const doneThisRun = state.done - state.alreadyDone;
  const rate = elapsedSeconds > 0 ? doneThisRun / elapsedSeconds : 0;
  const amount = state.total === null ? `${state.done} ${state.unit}` : `${state.done} of ${state.total} ${state.unit}`;
  const secondsLeft = state.total === null || rate === 0 ? null : Math.max(0, Math.round((state.total - state.done) / rate));
  const timeLeft = secondsLeft === null ? 'ETA unknown' : `ETA ${clockOf({ seconds: secondsLeft })}`;
  return `${label}: ${state.phase}, ${amount}, ${Math.round(rate)} per second, ${timeLeft}`;
}

export async function withProgress<Result>({
  label,
  write,
  now,
  intervalMilliseconds,
  repeat,
  run,
}: {
  label: string;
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
      write(`${progressLineOf({ label, state: holder.state, elapsedMilliseconds: now() - startedAt })}\n`);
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
  run,
  clock,
  repeat,
}: {
  label: string;
  run: (progress: ProgressReporter) => Promise<Result>;
  clock: () => number;
  repeat: Repeat;
}): Promise<Result> {
  return withProgress({
    label,
    write: (text) => process.stderr.write(text),
    now: clock,
    intervalMilliseconds: PROGRESS_INTERVAL_MILLISECONDS,
    repeat,
    run,
  });
}
