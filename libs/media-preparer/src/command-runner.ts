import { spawn } from 'node:child_process';

export type CommandResult = { status: number; output: string };

export type CommandRunner = (invocation: { program: string; args: string[]; input: string | null }) => Promise<CommandResult>;

export const runCommand: CommandRunner = ({ program, args, input }) =>
  new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (status) => resolve({ status: status === null ? 1 : status, output: Buffer.concat(chunks).toString('utf8') }));
    child.stdin.on('error', reject);
    child.stdin.end(input === null ? undefined : input);
  });
