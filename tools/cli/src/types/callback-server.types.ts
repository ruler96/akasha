export type CallbackServer = { redirectUri: string; code: Promise<string>; close: () => void };

export type StartCallbackServer = (input: { state: string; timeoutMilliseconds: number; locale: string }) => Promise<CallbackServer>;
