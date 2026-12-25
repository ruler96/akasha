import { LOOPBACK_HOST, OAuthParameter } from '@akasha/client';
import { CALLBACK_PATH } from './auth-constants';
import { CommandFailure } from './command-failure';
import {
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_OK_STATUS_CODE,
  ListenerLifetime,
  outputTextOf,
  OutputTextKey,
  PortBinding,
  type LoopbackListener,
} from '@akasha/core';

export type CallbackServer = { redirectUri: string; code: Promise<string>; close: () => void };
export type StartCallbackServer = (input: { state: string; timeoutMilliseconds: number; locale: string }) => Promise<CallbackServer>;

export function callbackServerStarterOf({ listen }: { listen: LoopbackListener }): StartCallbackServer {
  return async ({ state, timeoutMilliseconds, locale }) => {
    const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
    let settle: { resolve: (code: string) => void; reject: (error: Error) => void };
    const code = new Promise<string>((resolve, reject) => {
      settle = { resolve, reject };
    });
    const server = await listen({
      lifetime: {
        kind: ListenerLifetime.TimesOut,
        timeoutMilliseconds,
        onElapsed: () => settle.reject(new CommandFailure({ key: OutputTextKey.SignInTimedOut, values: {} })),
      },
      binding: { kind: PortBinding.AnyFree },
      onRequest: async ({ url }) => {
        if (url.pathname !== CALLBACK_PATH) return { status: HTTP_NOT_FOUND_STATUS_CODE, text: textOf(OutputTextKey.CallbackNotFound) };
        if (url.searchParams.get(OAuthParameter.State) !== state) {
          return { status: HTTP_BAD_REQUEST_STATUS_CODE, text: textOf(OutputTextKey.CallbackInvalidState) };
        }
        const refusal = url.searchParams.get(OAuthParameter.Error);
        if (refusal !== null) {
          settle.reject(new CommandFailure({ key: OutputTextKey.SignInRefused, values: { reason: refusal } }));
          return { status: HTTP_BAD_REQUEST_STATUS_CODE, text: textOf(OutputTextKey.CallbackRefused) };
        }
        const authorizationCode = url.searchParams.get(OAuthParameter.Code);
        if (authorizationCode === null) return { status: HTTP_BAD_REQUEST_STATUS_CODE, text: textOf(OutputTextKey.CallbackMissingCode) };
        settle.resolve(authorizationCode);
        return { status: HTTP_OK_STATUS_CODE, text: textOf(OutputTextKey.CallbackDonePage) };
      },
    });
    return {
      redirectUri: `http://${LOOPBACK_HOST}:${server.port}${CALLBACK_PATH}`,
      code,
      close: server.close,
    };
  };
}
