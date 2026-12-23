import { randomUUID } from 'node:crypto';
import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import { systemClock } from '@akasha/core';

export type Cancelable = { cancel: () => void };

export function randomToken(): string {
  return randomUUID();
}

export function processEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}

export function pauseFor({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function startTimer({ milliseconds, onElapsed }: { milliseconds: number; onElapsed: () => void }): Cancelable {
  const timer = setTimeout(onElapsed, milliseconds);
  return { cancel: () => clearTimeout(timer) };
}

export function repeatEvery({ milliseconds, run }: { milliseconds: number; run: () => void }): Cancelable {
  const timer = setInterval(run, milliseconds);
  return { cancel: () => clearInterval(timer) };
}

export function postJson({ url, body }: { url: string; body: unknown }): Promise<Response> {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

const nodeTimeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);

export function nodeFetcher(): Fetcher {
  return withTimeoutSignal({ fetcher: fetch, timeoutSignal: nodeTimeoutSignal });
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: pauseFor, jitter: Math.random, clock: systemClock.now };
}
