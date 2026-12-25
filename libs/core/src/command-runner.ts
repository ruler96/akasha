export enum CommandOutcomeKind {
  Completed = 'completed',
  TimedOut = 'timed-out',
  Killed = 'killed',
  OutputTooLarge = 'output-too-large',
  Aborted = 'aborted',
}

export type CommandResult = { kind: CommandOutcomeKind.Completed; status: number; output: string; errorOutput: string };

export type CommandStop =
  | { kind: CommandOutcomeKind.TimedOut }
  | { kind: CommandOutcomeKind.Killed; signal: string }
  | { kind: CommandOutcomeKind.OutputTooLarge }
  | { kind: CommandOutcomeKind.Aborted };

export type CommandOutcome = CommandResult | CommandStop;

export type CommandRunner = (invocation: {
  program: string;
  args: string[];
  input: string | null;
  signal?: AbortSignal;
}) => Promise<CommandOutcome>;
