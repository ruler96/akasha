import type { CommandOutcome } from './types/command-runner.types';

export type CommandRunner = (invocation: {
  program: string;
  args: string[];
  input: string | null;
  signal?: AbortSignal;
}) => Promise<CommandOutcome>;
