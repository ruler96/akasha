import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HTTP_BAD_REQUEST } from '@akasha/client';
import { LOOPBACK_HOST, OAuthParameter } from '@akasha/core';
import { CALLBACK_PATH, HTML_CONTENT_TYPE, HTTP_NOT_FOUND } from './auth-constants';
import { nodeTimerOf } from './adapters/node-adapters';
import { CommandFailure } from './command-failure';
import { outputTextOf, OutputTextKey } from '@akasha/core';

const HTTP_OK = 200;

export type CallbackServer = { redirectUri: string; code: Promise<string>; close: () => void };

function reply({ response, status, text }: { response: ServerResponse; status: number; text: string }): void {
  response.writeHead(status, { 'content-type': HTML_CONTENT_TYPE, connection: 'close' });
  response.end(text);
}

export async function startCallbackServer({
  state,
  timeoutMilliseconds,
  locale,
}: {
  state: string;
  timeoutMilliseconds: number;
  locale: string;
}): Promise<CallbackServer> {
  const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
  let settle: { resolve: (code: string) => void; reject: (error: Error) => void };
  const code = new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const server = createServer((request, response) => {
    const address = new URL(request.url === undefined ? '' : request.url, `http://${LOOPBACK_HOST}`);
    if (address.pathname !== CALLBACK_PATH)
      return reply({ response, status: HTTP_NOT_FOUND, text: textOf(OutputTextKey.CallbackNotFound) });
    if (address.searchParams.get(OAuthParameter.State) !== state) {
      return reply({ response, status: HTTP_BAD_REQUEST, text: textOf(OutputTextKey.CallbackInvalidState) });
    }
    const refusal = address.searchParams.get(OAuthParameter.Error);
    if (refusal !== null) {
      reply({ response, status: HTTP_BAD_REQUEST, text: textOf(OutputTextKey.CallbackRefused) });
      return settle.reject(new CommandFailure({ key: OutputTextKey.SignInRefused, values: { reason: refusal } }));
    }
    const authorizationCode = address.searchParams.get(OAuthParameter.Code);
    if (authorizationCode === null) return reply({ response, status: HTTP_BAD_REQUEST, text: textOf(OutputTextKey.CallbackMissingCode) });
    reply({ response, status: HTTP_OK, text: textOf(OutputTextKey.CallbackDonePage) });
    settle.resolve(authorizationCode);
  });
  const timer = nodeTimerOf()({
    milliseconds: timeoutMilliseconds,
    onElapsed: () => settle.reject(new CommandFailure({ key: OutputTextKey.SignInTimedOut, values: {} })),
  });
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
