import { spawn } from 'node:child_process';
import { COMMAND_ERROR_OUTPUT_MAX_BYTES, COMMAND_TIMEOUT_MILLISECONDS } from './constants';

export type CommandResult = { status: number; output: string; errorOutput: string };

export class OutputLimitError extends Error {
  constructor(readonly limitBytes: number) {
    super(`output is over ${limitBytes} bytes`);
  }
}

export type CommandRunner = (invocation: {
  program: string;
  args: string[];
  input: string | null;
  maxOutputBytes?: number | null;
}) => Promise<CommandResult>;

export function commandRunnerOf({ timeoutMilliseconds }: { timeoutMilliseconds: number }): CommandRunner {
  return ({ program, args, input, maxOutputBytes = null }) =>
    new Promise((resolve, reject) => {
      const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], timeout: timeoutMilliseconds });
      const chunks: Buffer[] = [];
      let outputBytes = 0;
      let errorTail = Buffer.alloc(0);
      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (maxOutputBytes !== null && outputBytes > maxOutputBytes) {
          child.kill();
          reject(new OutputLimitError(maxOutputBytes));
          return;
        }
        chunks.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errorTail = Buffer.concat([errorTail, chunk]).subarray(-COMMAND_ERROR_OUTPUT_MAX_BYTES);
      });
      child.on('error', reject);
      child.on('close', (status, signal) => {
        if (signal !== null) return reject(new Error(`${program} was stopped by ${signal}`));
        resolve({
          status: status === null ? 1 : status,
          output: Buffer.concat(chunks).toString('utf8'),
          errorOutput: errorTail.toString('utf8'),
        });
      });
      child.stdin.on('error', reject);
      child.stdin.end(input === null ? undefined : input);
    });
}

export const runCommand: CommandRunner = commandRunnerOf({ timeoutMilliseconds: COMMAND_TIMEOUT_MILLISECONDS });
