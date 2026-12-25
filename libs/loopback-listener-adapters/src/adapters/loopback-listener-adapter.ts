import {
  ListenerLifetime,
  LOOPBACK_HOST,
  PortBinding,
  type LoopbackListener,
  type LoopbackListenerLifetime,
  type LoopbackPortBinding,
  type LoopbackReply,
} from '@akasha/core';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ANY_FREE_PORT, HTML_CONTENT_TYPE, LOOPBACK_URL_BASE } from '../constants';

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

function listenPortOf({ binding }: { binding: LoopbackPortBinding }): number {
  if (binding.kind === PortBinding.AnyFree) return ANY_FREE_PORT;
  return binding.port;
}

function lifetimeTimerOf({
  lifetime,
  onElapsed,
}: {
  lifetime: LoopbackListenerLifetime;
  onElapsed: () => void;
}): { cancel: () => void } | null {
  if (lifetime.kind === ListenerLifetime.UntilClosed) return null;
  const timer = setTimeout(onElapsed, lifetime.timeoutMilliseconds);
  return { cancel: () => clearTimeout(timer) };
}

export function nodeLoopbackListener(): LoopbackListener {
  return async ({ lifetime, binding, onRequest, onElapsed }) => {
    const server = createServer(async (request, response) => {
      const url = new URL(request.url === undefined ? '' : request.url, LOOPBACK_URL_BASE);
      const text = await bodyTextOf({ request });
      replyOf({ response, ...(await onRequest({ url, headerOf: headerOfOf({ request }), text })) });
    });
    const timer = lifetimeTimerOf({ lifetime, onElapsed });
    await new Promise<void>((resolve) => server.listen(listenPortOf({ binding }), LOOPBACK_HOST, resolve));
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
