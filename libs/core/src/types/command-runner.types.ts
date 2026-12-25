import type { CommandOutcomeKind } from '../command-runner';

export type CommandResult = { kind: CommandOutcomeKind.Completed; status: number; output: string; errorOutput: string };

export type CommandStop =
  | { kind: CommandOutcomeKind.TimedOut }
  | { kind: CommandOutcomeKind.Killed; signal: string }
  | { kind: CommandOutcomeKind.OutputTooLarge }
  | { kind: CommandOutcomeKind.Aborted };

export type CommandOutcome = CommandResult | CommandStop;
