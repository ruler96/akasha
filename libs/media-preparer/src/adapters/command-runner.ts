import { spawn } from 'node:child_process';
import {
  COMMAND_ABORTED_REASON,
  COMMAND_ERROR_OUTPUT_MAX_BYTES,
  COMMAND_KILL_GRACE_MILLISECONDS,
  COMMAND_OUTPUT_MAX_BYTES,
  COMMAND_STOPPED_BY_SIGNAL_REASON_PREFIX,
  COMMAND_TIMED_OUT_REASON,
  COMMAND_TIMEOUT_MILLISECONDS,
} from '../constants';

export enum CommandSignal {
  Terminate = 'SIGTERM',
  Kill = 'SIGKILL',
}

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

export function commandRunnerOf({ timeoutMilliseconds }: { timeoutMilliseconds: number }): CommandRunner {
  return ({ program, args, input, signal }) =>
    new Promise((resolve, reject) => {
      const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      let outputBytes = 0;
      let errorTail = Buffer.alloc(0);
      let stoppedBy: CommandOutcome | null = null;
      let killTimer: NodeJS.Timeout | null = null;
      const abort = () => stopWith({ outcome: { kind: CommandOutcomeKind.Aborted } });
      const stopWith = ({ outcome }: { outcome: CommandStop }) => {
        if (stoppedBy !== null) return;
        stoppedBy = outcome;
        child.kill(CommandSignal.Terminate);
        killTimer = setTimeout(() => {
          child.kill(CommandSignal.Kill);
          child.stdout.destroy();
          child.stderr.destroy();
          resolve(outcome);
        }, COMMAND_KILL_GRACE_MILLISECONDS);
      };
      const timeoutTimer = setTimeout(() => stopWith({ outcome: { kind: CommandOutcomeKind.TimedOut } }), timeoutMilliseconds);
      const clearTimers = () => {
        clearTimeout(timeoutTimer);
        if (killTimer !== null) clearTimeout(killTimer);
        if (signal !== undefined) signal.removeEventListener('abort', abort);
      };
      if (signal !== undefined) signal.addEventListener('abort', abort, { once: true });
      if (signal?.aborted === true) abort();
      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes > COMMAND_OUTPUT_MAX_BYTES) return stopWith({ outcome: { kind: CommandOutcomeKind.OutputTooLarge } });
        chunks.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errorTail = Buffer.concat([errorTail, chunk]).subarray(-COMMAND_ERROR_OUTPUT_MAX_BYTES);
      });
      child.on('error', (error) => {
        clearTimers();
        reject(error);
      });
      child.on('close', (status, signal) => {
        clearTimers();
        if (stoppedBy !== null) return resolve(stoppedBy);
        if (signal !== null) return resolve({ kind: CommandOutcomeKind.Killed, signal });
        resolve({
          kind: CommandOutcomeKind.Completed,
          status: status === null ? 1 : status,
          output: Buffer.concat(chunks).toString('utf8'),
          errorOutput: errorTail.toString('utf8'),
        });
      });
      child.stdin.on('error', (error) => {
        if (stoppedBy !== null) return;
        clearTimers();
        reject(error);
      });
      child.stdin.end(input === null ? undefined : input);
    });
}

const defaultRunner: CommandRunner = commandRunnerOf({ timeoutMilliseconds: COMMAND_TIMEOUT_MILLISECONDS });

export function runCommand(invocation: Parameters<CommandRunner>[0]): Promise<CommandOutcome> {
  return defaultRunner(invocation);
}
