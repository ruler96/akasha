import { CommandOutcomeKind, type CommandOutcome, type CommandResult, type CommandRunner, type CommandStop } from '@akasha/core';
import {
  COMMAND_ABORTED_REASON,
  COMMAND_OUTPUT_MAX_BYTES,
  COMMAND_STOPPED_BY_SIGNAL_REASON_PREFIX,
  COMMAND_TIMED_OUT_REASON,
} from './constants';

export function stoppedReasonOf({ outcome }: { outcome: CommandStop }): string {
  if (outcome.kind === CommandOutcomeKind.TimedOut) return COMMAND_TIMED_OUT_REASON;
  if (outcome.kind === CommandOutcomeKind.Killed) return `${COMMAND_STOPPED_BY_SIGNAL_REASON_PREFIX} ${outcome.signal}`;
  if (outcome.kind === CommandOutcomeKind.Aborted) return COMMAND_ABORTED_REASON;
  return `printed more than ${COMMAND_OUTPUT_MAX_BYTES} bytes`;
}

export function completedOf({ program, outcome }: { program: string; outcome: CommandOutcome }): CommandResult {
  if (outcome.kind === CommandOutcomeKind.Completed) return outcome;
  throw new Error(`${program} ${stoppedReasonOf({ outcome })}`);
}

export function scopedRunOf({ run, signal }: { run: CommandRunner; signal: AbortSignal | undefined }): CommandRunner {
  if (signal === undefined) return run;
  return (invocation) => run({ ...invocation, signal });
}
