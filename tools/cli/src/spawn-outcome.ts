import type { SpawnSyncReturns } from 'node:child_process';

export type SpawnEnd = { status: number | null; signal: NodeJS.Signals | null; errorText: string | null };

export function spawnEndOf({ result }: { result: Pick<SpawnSyncReturns<string>, 'status' | 'signal' | 'error'> }): SpawnEnd {
  return { status: result.status, signal: result.signal, errorText: errorTextOf({ error: result.error }) };
}

export function spawnEndTextOf({ end }: { end: SpawnEnd }): string {
  if (end.errorText !== null) return `spawn error ${end.errorText}`;
  if (end.signal !== null) return `killed by ${end.signal}`;
  return `exit ${end.status}`;
}

function errorTextOf({ error }: { error: Error | undefined }): string | null {
  if (error === undefined) return null;
  const { code } = error as NodeJS.ErrnoException;
  if (code === undefined) return error.message;
  return code;
}
