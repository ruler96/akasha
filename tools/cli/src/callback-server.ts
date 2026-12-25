import { HTTP_BAD_REQUEST, LOOPBACK_HOST, OAuthParameter } from '@akasha/client';
import { CALLBACK_PATH, HTTP_NOT_FOUND } from './auth-constants';
import { CommandFailure } from './command-failure';
import { outputTextOf, OutputTextKey } from '@akasha/core';

const HTTP_OK = 200;

export type CallbackServer = { redirectUri: string; code: Promise<string>; close: () => void };
export type CallbackReply = { status: number; text: string };
type LoopbackServer = { port: number; close: () => void };
export type LoopbackListener = (input: {
  timeoutMilliseconds: number;
  onRequest: (input: { url: URL }) => CallbackReply;
  onElapsed: () => void;
}) => Promise<LoopbackServer>;
export type StartCallbackServer = (input: { state: string; timeoutMilliseconds: number; locale: string }) => Promise<CallbackServer>;

export function callbackServerStarterOf({ listen }: { listen: LoopbackListener }): StartCallbackServer {
  return async ({ state, timeoutMilliseconds, locale }) => {
    const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
    let settle: { resolve: (code: string) => void; reject: (error: Error) => void };
    const code = new Promise<string>((resolve, reject) => {
      settle = { resolve, reject };
    });
    const server = await listen({
      timeoutMilliseconds,
      onElapsed: () => settle.reject(new CommandFailure({ key: OutputTextKey.SignInTimedOut, values: {} })),
      onRequest: ({ url }) => {
        if (url.pathname !== CALLBACK_PATH) return { status: HTTP_NOT_FOUND, text: textOf(OutputTextKey.CallbackNotFound) };
        if (url.searchParams.get(OAuthParameter.State) !== state) {
          return { status: HTTP_BAD_REQUEST, text: textOf(OutputTextKey.CallbackInvalidState) };
        }
        const refusal = url.searchParams.get(OAuthParameter.Error);
        if (refusal !== null) {
          settle.reject(new CommandFailure({ key: OutputTextKey.SignInRefused, values: { reason: refusal } }));
          return { status: HTTP_BAD_REQUEST, text: textOf(OutputTextKey.CallbackRefused) };
        }
        const authorizationCode = url.searchParams.get(OAuthParameter.Code);
        if (authorizationCode === null) return { status: HTTP_BAD_REQUEST, text: textOf(OutputTextKey.CallbackMissingCode) };
        settle.resolve(authorizationCode);
        return { status: HTTP_OK, text: textOf(OutputTextKey.CallbackDonePage) };
      },
    });
    return {
      redirectUri: `http://${LOOPBACK_HOST}:${server.port}${CALLBACK_PATH}`,
      code,
      close: server.close,
    };
  };
}
