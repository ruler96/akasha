import type { SpawnSyncReturns } from 'node:child_process';
import { outputTemplateOf, OutputTextKey } from '@akasha/core';

export type SpawnEnd = { status: number | null; signal: NodeJS.Signals | null; errorText: string | null };

export function spawnEndOf({ result }: { result: Pick<SpawnSyncReturns<string>, 'status' | 'signal' | 'error'> }): SpawnEnd {
  return { status: result.status, signal: result.signal, errorText: errorTextOf({ error: result.error }) };
}

export function spawnEndTextOf({ end, locale }: { end: SpawnEnd; locale: string }): string {
  if (end.errorText !== null) return outputTemplateOf({ key: OutputTextKey.SpawnError, locale, values: { detail: end.errorText } }).text;
  if (end.signal !== null) return outputTemplateOf({ key: OutputTextKey.SpawnKilled, locale, values: { signal: end.signal } }).text;
  return outputTemplateOf({ key: OutputTextKey.SpawnExit, locale, values: { status: String(end.status) } }).text;
}

function errorTextOf({ error }: { error: Error | undefined }): string | null {
  if (error === undefined) return null;
  const { code } = error as NodeJS.ErrnoException;
  if (code === undefined) return error.message;
  return code;
}
