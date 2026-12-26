import {
  AuthenticationExpiredError,
  type ProtocolAnswerReader,
  HTTP_OK_STATUS_CODE,
  HTTP_SERVER_ERROR_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';

const JSON_CONTENT_TYPE = 'application/json';
const PROTOCOL_BODY = { jsonrpc: '2.0', id: 1, result: { ok: true } };

export function runAnswerReaderContract({ createReader }: { createReader: () => ProtocolAnswerReader }): void {
  describe('answer reader contract', () => {
    it('returns the protocol body of a successful answer', async () => {
      const response = new Response(JSON.stringify(PROTOCOL_BODY), {
        status: HTTP_OK_STATUS_CODE,
        headers: { 'content-type': JSON_CONTENT_TYPE },
      });
      expect(await createReader()({ response })).toEqual(PROTOCOL_BODY);
    });

    it('reports an expired token as an authentication expiry', async () => {
      const response = new Response('', { status: HTTP_UNAUTHORIZED_STATUS_CODE });
      await expect(createReader()({ response })).rejects.toBeInstanceOf(AuthenticationExpiredError);
    });

    it('names the status of a failed answer', async () => {
      const response = new Response('', { status: HTTP_SERVER_ERROR_STATUS_CODE });
      await expect(createReader()({ response })).rejects.toThrow(`Server answered ${HTTP_SERVER_ERROR_STATUS_CODE}`);
    });
  });
}
