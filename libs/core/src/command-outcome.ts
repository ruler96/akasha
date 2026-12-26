import { CommandOutcomeKind } from './command-runner';
import type { CommandOutcome, CommandResult, CommandStop } from './types/command-runner.types';
import {
  COMMAND_ABORTED_REASON,
  COMMAND_STOPPED_BY_SIGNAL_REASON_PREFIX,
  COMMAND_TIMED_OUT_REASON,
  MEDIA_PDF_TEXT_CEILING_BYTES,
} from './constants';

export function stoppedReasonOf({ outcome }: { outcome: CommandStop }): string {
  if (outcome.kind === CommandOutcomeKind.TimedOut) return COMMAND_TIMED_OUT_REASON;
  if (outcome.kind === CommandOutcomeKind.Killed) return `${COMMAND_STOPPED_BY_SIGNAL_REASON_PREFIX} ${outcome.signal}`;
  if (outcome.kind === CommandOutcomeKind.Aborted) return COMMAND_ABORTED_REASON;
  return `printed more than ${MEDIA_PDF_TEXT_CEILING_BYTES} bytes`;
}

export function completedOf({ program, outcome }: { program: string; outcome: CommandOutcome }): CommandResult {
  if (outcome.kind === CommandOutcomeKind.Completed) return outcome;
  throw new Error(`${program} ${stoppedReasonOf({ outcome })}`);
}
