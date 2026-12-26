import { HttpsReplyKind, type HttpsListener, type HttpsRequest } from '@akasha/core';
import type { IncomingMessage } from 'node:http';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { ALL_INTERFACES_HOST } from '../constants';

async function bodyOf({ request }: { request: IncomingMessage }): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return new Uint8Array(Buffer.concat(chunks));
}

function headersOf({ request }: { request: IncomingMessage }): Record<string, string> {
  return Object.fromEntries(Object.entries(request.headers).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value]] : [])));
}

async function httpsRequestOf({ request }: { request: IncomingMessage }): Promise<HttpsRequest> {
  if (request.url === undefined || request.method === undefined) throw new Error('request has no method or path');
  return { method: request.method, path: request.url, headers: headersOf({ request }), body: await bodyOf({ request }) };
}

export function nodeHttpsListener(): HttpsListener {
  return async ({ tls, port, onRequest }) => {
    const server = createServer({ cert: tls.certificate, key: tls.privateKey }, async (request, response) => {
      const reply = await onRequest(await httpsRequestOf({ request }));
      if (reply.kind === HttpsReplyKind.Drop) {
        request.socket.destroy();
        return;
      }
      response.writeHead(reply.status, reply.headers);
      response.end(reply.body);
    });
    await new Promise<void>((resolve) => server.listen(port, ALL_INTERFACES_HOST, resolve));
    return {
      port: (server.address() as AddressInfo).port,
      close() {
        server.close();
        server.closeAllConnections();
      },
    };
  };
}
