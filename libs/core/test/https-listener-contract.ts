import { describe, expect, it } from 'vitest';
import { HTTP_CREATED_STATUS_CODE } from '../src/constants';
import { HttpsReplyKind } from '../src/https-listener';
import type { HttpsListener } from '../src/https-listener-port';
import type { HttpsTlsOptions } from '../src/types/https-listener.types';

const ANY_FREE_PORT = 0;
const REQUEST_BYTES = new Uint8Array([0, 1, 2, 254, 255]);
const REPLY_BYTES = new Uint8Array([255, 254, 0, 7]);

type ContractRequest = { port: number; method: string; path: string; headers: Record<string, string>; body: Uint8Array };

type ContractReply = { status: number; headers: Record<string, string>; body: Uint8Array };

export function describeHttpsListenerContract({
  name,
  listenerOf,
  tlsOf,
  requestOf,
}: {
  name: string;
  listenerOf: () => HttpsListener;
  tlsOf: () => Promise<HttpsTlsOptions>;
  requestOf: (request: ContractRequest) => Promise<ContractReply | null>;
}): void {
  describe(`${name} https listener contract`, () => {
    it('hands the handler the method, path, headers and bytes, and sends back the status, headers and bytes', async () => {
      const received: { method: string; path: string; probe: string | undefined; body: Uint8Array }[] = [];
      const server = await listenerOf()({
        tls: await tlsOf(),
        port: ANY_FREE_PORT,
        onRequest: async ({ method, path, headers, body }) => {
          received.push({ method, path, probe: headers['x-probe'], body });
          return { kind: HttpsReplyKind.Answer, status: HTTP_CREATED_STATUS_CODE, headers: { 'x-answer': 'yes' }, body: REPLY_BYTES };
        },
      });
      try {
        const reply = await requestOf({
          port: server.port,
          method: 'POST',
          path: '/probe?x=1',
          headers: { 'x-probe': 'seen' },
          body: REQUEST_BYTES,
        });
        expect(received).toEqual([{ method: 'POST', path: '/probe?x=1', probe: 'seen', body: REQUEST_BYTES }]);
        expect(reply?.status).toBe(HTTP_CREATED_STATUS_CODE);
        expect(reply?.headers['x-answer']).toBe('yes');
        expect(reply?.body).toEqual(REPLY_BYTES);
      } finally {
        server.close();
      }
    });

    it('closes the connection without a reply when the handler drops the request', async () => {
      const server = await listenerOf()({
        tls: await tlsOf(),
        port: ANY_FREE_PORT,
        onRequest: async () => ({ kind: HttpsReplyKind.Drop }),
      });
      try {
        expect(await requestOf({ port: server.port, method: 'GET', path: '/', headers: {}, body: new Uint8Array() })).toBeNull();
      } finally {
        server.close();
      }
    });

    it('reports the port it listens on when asked for any free port', async () => {
      const server = await listenerOf()({
        tls: await tlsOf(),
        port: ANY_FREE_PORT,
        onRequest: async () => ({ kind: HttpsReplyKind.Drop }),
      });
      server.close();
      expect(server.port).toBeGreaterThan(0);
    });
  });
}
