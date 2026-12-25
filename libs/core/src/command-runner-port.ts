import type { CommandOutcome } from './command-runner';

export type CommandRunner = (invocation: {
  program: string;
  args: string[];
  input: string | null;
  signal?: AbortSignal;
}) => Promise<CommandOutcome>;
