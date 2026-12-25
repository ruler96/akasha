import { z } from 'zod';
import type { ExportManifest } from '../src/types/cutover-rehearse-input.types';

export enum ExportInputFile {
  Records = 'records.jsonl',
  Manifest = 'manifest.json',
}

const JSON_LINES_SEPARATOR = '\n';

const recordHeaderSchema = z.object({ record: z.string() });

export const manifestSchema = z.object({
  counts: z.record(z.string(), z.number().int().nonnegative()),
  files: z.array(z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int().nonnegative() })),
});

export function manifestOf({ text }: { text: string }): ExportManifest {
  return manifestSchema.parse(JSON.parse(text));
}

export function recordHeadersOf({ text }: { text: string }): { record: string }[] {
  return text
    .split(JSON_LINES_SEPARATOR)
    .filter((line) => line !== '')
    .map((line) => recordHeaderSchema.parse(JSON.parse(line)));
}

export function jsonLinesOf({ text }: { text: string }): unknown[] {
  return text
    .split(JSON_LINES_SEPARATOR)
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as unknown);
}

function countOfKindIn({ counts, kind }: { counts: Record<string, number>; kind: string }): number {
  const count = counts[kind];
  return count === undefined ? 0 : count;
}

function countsOfHeaders({ headers }: { headers: { record: string }[] }): Record<string, number> {
  return headers.reduce<Record<string, number>>(
    (counts, { record }) => ({ ...counts, [record]: countOfKindIn({ counts, kind: record }) + 1 }),
    {},
  );
}

export function manifestCountsMatchOf({ manifest, headers }: { manifest: ExportManifest; headers: { record: string }[] }): boolean {
  const actual = countsOfHeaders({ headers });
  const kinds = new Set([...Object.keys(manifest.counts), ...Object.keys(actual)]);
  return [...kinds].every((kind) => countOfKindIn({ counts: manifest.counts, kind }) === countOfKindIn({ counts: actual, kind }));
}

const RETRY_AFTER_HEADER = 'retry-after';
const MILLISECONDS_PER_SECOND = 1000;
const DEFAULT_RETRY_AFTER_MILLISECONDS = 60 * MILLISECONDS_PER_SECOND;
const UNKNOWN_FAILURE_MESSAGE = 'unknown failure';

export function failureReasonOf({ error }: { error: unknown }): string {
  if (!(error instanceof Error)) return UNKNOWN_FAILURE_MESSAGE;
  const { cause } = error;
  if (!(cause instanceof Error)) return error.message;
  const code: unknown = Reflect.get(cause, 'code');
  return typeof code === 'string' ? code : cause.message;
}

export const BATCH_INTERVAL_MILLISECONDS = 600;

export function paceMillisecondsOf({ elapsedMilliseconds }: { elapsedMilliseconds: number }): number {
  return Math.max(0, BATCH_INTERVAL_MILLISECONDS - elapsedMilliseconds);
}

export function retryAfterMillisecondsOf({ response }: { response: Response }): number {
  const seconds = Number(response.headers.get(RETRY_AFTER_HEADER));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * MILLISECONDS_PER_SECOND : DEFAULT_RETRY_AFTER_MILLISECONDS;
}

export class RetryableRequestError extends Error {}

export class UnauthorizedRequestError extends Error {}

async function answerOrUnauthorizedOf<Reply>({ send }: { send: () => Promise<Reply> }): Promise<Reply | UnauthorizedRequestError> {
  return send().catch((error: unknown) => {
    if (error instanceof UnauthorizedRequestError) return error;
    throw error;
  });
}

export async function sendWithRefreshOf<Reply>({
  send,
  refresh,
  label,
  log,
}: {
  send: () => Promise<Reply>;
  refresh: () => Promise<void>;
  label: string;
  log: (message: string) => void;
}): Promise<Reply> {
  const firstAttempt = await answerOrUnauthorizedOf({ send });
  if (!(firstAttempt instanceof UnauthorizedRequestError)) return firstAttempt;
  log(`${label} refused with 401; refreshing the access token once`);
  await refresh();
  const secondAttempt = await answerOrUnauthorizedOf({ send });
  if (secondAttempt instanceof UnauthorizedRequestError)
    throw new Error(`${label} refused after a token refresh: ${secondAttempt.message}`);
  return secondAttempt;
}

export async function sendWithRetriesOf<Reply>({
  send,
  label,
  retryLimit,
  log,
}: {
  send: () => Promise<Reply>;
  label: string;
  retryLimit: number;
  log: (message: string) => void;
}): Promise<Reply> {
  return attemptOf({ send, label, retryLimit, log, attempt: 1 });
}

async function attemptOf<Reply>({
  send,
  label,
  retryLimit,
  log,
  attempt,
}: {
  send: () => Promise<Reply>;
  label: string;
  retryLimit: number;
  log: (message: string) => void;
  attempt: number;
}): Promise<Reply> {
  return send().catch((error: unknown) => {
    if (!(error instanceof RetryableRequestError)) throw error;
    if (attempt > retryLimit) throw new Error(`${label} failed after ${attempt} attempts: ${error.message}`);
    log(`${label}: ${error.message}; sending it again (attempt ${attempt + 1})`);
    return attemptOf({ send, label, retryLimit, log, attempt: attempt + 1 });
  });
}
