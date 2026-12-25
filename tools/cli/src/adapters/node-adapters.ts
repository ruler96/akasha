import { LOOPBACK_HOST, withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import {
  type Environment,
  type HomeDirectory,
  ListenerLifetime,
  type LoopbackListener,
  type LoopbackListenerLifetime,
  type LoopbackReply,
  type Pause,
  type Repeat,
  type Timer,
  systemClock,
} from '@akasha/core';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { HTML_CONTENT_TYPE } from '../auth-constants';

export function nodeHomeDirectoryOf(): HomeDirectory {
  return {
    path: () => {
      try {
        return homedir();
      } catch {
        return null;
      }
    },
  };
}

export function nodeEnvironmentOf(): Environment {
  return {
    valueOf: ({ name }) => {
      const value = process.env[name];
      if (value === undefined) return null;
      return value;
    },
  };
}

export function nodePauseOf(): Pause {
  return ({ milliseconds, signal }) => delay(milliseconds, undefined, { signal });
}

export function nodeTimerOf(): Timer {
  return ({ milliseconds, onElapsed }) => {
    const timer = setTimeout(onElapsed, milliseconds);
    return { cancel: () => clearTimeout(timer) };
  };
}

export function nodeRepeatOf(): Repeat {
  return ({ milliseconds, run }) => {
    const timer = setInterval(run, milliseconds);
    return { cancel: () => clearInterval(timer) };
  };
}

export function nodeFetcher(): Fetcher {
  const timeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);
  return withTimeoutSignal({ fetcher: fetch, timeoutSignal });
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: nodePauseOf(), jitter: Math.random, clock: systemClock.now };
}

function replyOf({ response, status, text }: { response: ServerResponse } & LoopbackReply): void {
  response.writeHead(status, { 'content-type': HTML_CONTENT_TYPE, connection: 'close' });
  response.end(text);
}

async function bodyTextOf({ request }: { request: IncomingMessage }): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function headerOfOf({ request }: { request: IncomingMessage }): (name: string) => string | null {
  return (name) => {
    const value = request.headers[name];
    return typeof value === 'string' ? value : null;
  };
}

function lifetimeTimerOf({ lifetime, onElapsed }: { lifetime: LoopbackListenerLifetime; onElapsed: () => void }): ReturnType<Timer> | null {
  if (lifetime.kind === ListenerLifetime.UntilClosed) return null;
  return nodeTimerOf()({ milliseconds: lifetime.timeoutMilliseconds, onElapsed });
}

export function nodeLoopbackListener(): LoopbackListener {
  return async ({ lifetime, onRequest, onElapsed }) => {
    const server = createServer(async (request, response) => {
      const url = new URL(request.url === undefined ? '' : request.url, `http://${LOOPBACK_HOST}`);
      const text = await bodyTextOf({ request });
      replyOf({ response, ...(await onRequest({ url, headerOf: headerOfOf({ request }), text })) });
    });
    const timer = lifetimeTimerOf({ lifetime, onElapsed });
    await new Promise<void>((resolve) => server.listen(0, LOOPBACK_HOST, resolve));
    const { port } = server.address() as AddressInfo;
    return {
      port,
      close() {
        if (timer !== null) timer.cancel();
        server.close();
        server.closeAllConnections();
      },
    };
  };
}
