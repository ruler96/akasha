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

async function bodyBytesOf({ request }: { request: IncomingMessage }): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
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

function lifetimeTimerOf({ lifetime }: { lifetime: LoopbackListenerLifetime }): { cancel: () => void } | null {
  if (lifetime.kind === ListenerLifetime.UntilClosed) return null;
  const timer = setTimeout(lifetime.onElapsed, lifetime.timeoutMilliseconds);
  return { cancel: () => clearTimeout(timer) };
}

export function nodeLoopbackListener(): LoopbackListener {
  return async ({ lifetime, binding, onRequest }) => {
    const server = createServer(async (request, response) => {
      const url = new URL(request.url === undefined ? '' : request.url, LOOPBACK_URL_BASE);
      const bytes = await bodyBytesOf({ request });
      const method = request.method === undefined ? '' : request.method;
      replyOf({
        response,
        ...(await onRequest({
          method,
          url,
          headerOf: headerOfOf({ request }),
          text: bytes.toString('utf8'),
          bytes: new Uint8Array(bytes),
        })),
      });
    });
    const timer = lifetimeTimerOf({ lifetime });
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
