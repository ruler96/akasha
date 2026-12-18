import { spawn } from 'node:child_process';
import { COMMAND_TIMEOUT_MILLISECONDS } from './constants';

export type CommandResult = { status: number; output: string; errorOutput: string };

export type CommandRunner = (invocation: { program: string; args: string[]; input: string | null }) => Promise<CommandResult>;

export function commandRunnerOf({ timeoutMilliseconds }: { timeoutMilliseconds: number }): CommandRunner {
  return ({ program, args, input }) =>
    new Promise((resolve, reject) => {
      const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], timeout: timeoutMilliseconds });
      const chunks: Buffer[] = [];
      const errorChunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => errorChunks.push(chunk));
      child.on('error', reject);
      child.on('close', (status, signal) => {
        if (signal !== null) return reject(new Error(`${program} was stopped by ${signal}`));
        resolve({
          status: status === null ? 1 : status,
          output: Buffer.concat(chunks).toString('utf8'),
          errorOutput: Buffer.concat(errorChunks).toString('utf8'),
        });
      });
      child.stdin.on('error', reject);
      child.stdin.end(input === null ? undefined : input);
    });
}

export const runCommand: CommandRunner = commandRunnerOf({ timeoutMilliseconds: COMMAND_TIMEOUT_MILLISECONDS });
