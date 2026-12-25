import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  nodeEnvironmentOf,
  nodeFetcher,
  nodeHomeDirectoryOf,
  nodeLoopbackListener,
  nodeRepeatOf,
  nodeRetryAdapters,
  nodeTimerOf,
  nodePauseOf,
} from './node-adapters';
import { NEVER_ABORTED_SIGNAL } from '../constants';
import { ListenerLifetime } from '@akasha/core';

const SHORT_MILLISECONDS = 5;
const UNTIL_CLOSED_OBSERVATION_MILLISECONDS = 50;
const LONG_MILLISECONDS = 60_000;
const HTTP_CREATED = 201;
const CLOCK_TOLERANCE_MILLISECONDS = 1000;

describe('node adapters', () => {
  it('builds retry adapters with a random jitter in [0, 1) and a clock that reads the current time', () => {
    const adapters = nodeRetryAdapters();
    expect(adapters.jitter()).toBeGreaterThanOrEqual(0);
    expect(adapters.jitter()).toBeLessThan(1);
    expect(Math.abs(adapters.clock() - Date.now())).toBeLessThan(CLOCK_TOLERANCE_MILLISECONDS);
  });

  it('builds a fetcher that is a function', () => {
    expect(typeof nodeFetcher()).toBe('function');
  });

  it('exposes the process environment', () => {
    expect(nodeEnvironmentOf().valueOf({ name: 'PATH' })).toBe(process.env.PATH);
  });

  it('waits for the given milliseconds', async () => {
    const startedAt = Date.now();
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(SHORT_MILLISECONDS - 1);
  });

  it('runs a timer once and lets it be cancelled', async () => {
    const elapsed: string[] = [];
    nodeTimerOf()({ milliseconds: SHORT_MILLISECONDS, onElapsed: () => elapsed.push('fired') });
    nodeTimerOf()({ milliseconds: SHORT_MILLISECONDS, onElapsed: () => elapsed.push('cancelled') }).cancel();
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS * 4, signal: NEVER_ABORTED_SIGNAL });
    expect(elapsed).toEqual(['fired']);
  });

  it('repeats until cancelled', async () => {
    let runs = 0;
    const repetition = nodeRepeatOf()({ milliseconds: SHORT_MILLISECONDS, run: () => (runs += 1) });
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS * 6, signal: NEVER_ABORTED_SIGNAL });
    repetition.cancel();
    const runsAtCancel = runs;
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS * 4, signal: NEVER_ABORTED_SIGNAL });
    expect(runsAtCancel).toBeGreaterThan(0);
    expect(runs).toBe(runsAtCancel);
  });
});

describe('nodeHomeDirectoryOf', () => {
  it('returns the home directory of the process', () => {
    expect(nodeHomeDirectoryOf().path()).toBe(homedir());
  });

  it('hands the loopback listener a request with its url, headers and body, and sends back the reply', async () => {
    const received: { path: string; header: string | null; text: string }[] = [];
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.TimesOut, timeoutMilliseconds: LONG_MILLISECONDS },
      onElapsed: () => undefined,
      onRequest: async ({ url, headerOf, text }) => {
        received.push({ path: url.pathname, header: headerOf('x-probe'), text });
        return { status: HTTP_CREATED, text: 'stored' };
      },
    });
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/probe`, {
        method: 'POST',
        headers: { 'x-probe': 'yes' },
        body: 'payload',
      });
      expect(response.status).toBe(HTTP_CREATED);
      expect(await response.text()).toBe('stored');
      expect(received).toEqual([{ path: '/probe', header: 'yes', text: 'payload' }]);
    } finally {
      server.close();
    }
  });

  it('never reports elapsed for a loopback listener whose lifetime is until closed', async () => {
    let elapsed = false;
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      onElapsed: () => {
        elapsed = true;
      },
      onRequest: async () => ({ status: HTTP_CREATED, text: '' }),
    });
    await nodePauseOf()({ milliseconds: UNTIL_CLOSED_OBSERVATION_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    server.close();
    expect(elapsed).toBe(false);
  });

  it('reports elapsed when a loopback listener reaches its timeout', async () => {
    let markElapsed: () => void = () => undefined;
    const elapsed = new Promise<void>((resolve) => {
      markElapsed = resolve;
    });
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.TimesOut, timeoutMilliseconds: SHORT_MILLISECONDS },
      onElapsed: markElapsed,
      onRequest: async () => ({ status: HTTP_CREATED, text: '' }),
    });
    await elapsed;
    server.close();
  });
});
