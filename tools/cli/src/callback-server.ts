import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HTTP_BAD_REQUEST, LOOPBACK_HOST, OAuthParameter } from '@akasha/client';
import { CALLBACK_DONE_PAGE, CALLBACK_PATH, HTTP_NOT_FOUND } from './auth-constants';
import { startTimer } from './node-adapters';

const HTTP_OK = 200;
const INVALID_STATE_TEXT = 'Invalid state';
const NOT_FOUND_TEXT = 'Not found';
const MISSING_CODE_TEXT = 'Missing code';
const REFUSED_TEXT = 'Sign-in refused';

export type CallbackServer = { redirectUri: string; code: Promise<string>; close: () => void };

function reply({ response, status, text }: { response: ServerResponse; status: number; text: string }): void {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
  response.end(text);
}

export async function startCallbackServer({
  state,
  timeoutMilliseconds,
}: {
  state: string;
  timeoutMilliseconds: number;
}): Promise<CallbackServer> {
  let settle: { resolve: (code: string) => void; reject: (error: Error) => void };
  const code = new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const server = createServer((request, response) => {
    const address = new URL(request.url === undefined ? '' : request.url, `http://${LOOPBACK_HOST}`);
    if (address.pathname !== CALLBACK_PATH) return reply({ response, status: HTTP_NOT_FOUND, text: NOT_FOUND_TEXT });
    if (address.searchParams.get(OAuthParameter.State) !== state) {
      return reply({ response, status: HTTP_BAD_REQUEST, text: INVALID_STATE_TEXT });
    }
    const refusal = address.searchParams.get(OAuthParameter.Error);
    if (refusal !== null) {
      reply({ response, status: HTTP_BAD_REQUEST, text: REFUSED_TEXT });
      return settle.reject(new Error(`Sign-in refused: ${refusal}`));
    }
    const authorizationCode = address.searchParams.get(OAuthParameter.Code);
    if (authorizationCode === null) return reply({ response, status: HTTP_BAD_REQUEST, text: MISSING_CODE_TEXT });
    reply({ response, status: HTTP_OK, text: CALLBACK_DONE_PAGE });
    settle.resolve(authorizationCode);
  });
  const timer = startTimer({ milliseconds: timeoutMilliseconds, onElapsed: () => settle.reject(new Error('Sign-in timed out')) });
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK_HOST, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    redirectUri: `http://${LOOPBACK_HOST}:${port}${CALLBACK_PATH}`,
    code,
    close() {
      timer.cancel();
      server.close();
      server.closeAllConnections();
    },
  };
}
