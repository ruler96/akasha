import type { ChildProcess } from 'node:child_process';

export type WranglerServerPort = {
  runCommand({ args, env }: { args: string[]; env: NodeJS.ProcessEnv }): void;
  startDevelopment({ args, env, logPath }: { args: string[]; env: NodeJS.ProcessEnv; logPath: string }): ChildProcess;
};
