export type LoopbackRequest = { url: URL; headerOf: (name: string) => string | null; text: string };
export type LoopbackReply = { status: number; text: string };
type LoopbackServer = { port: number; close: () => void };

export enum ListenerLifetime {
  UntilClosed = 'until-closed',
  TimesOut = 'times-out',
}

export type LoopbackListenerLifetime =
  { kind: ListenerLifetime.UntilClosed } | { kind: ListenerLifetime.TimesOut; timeoutMilliseconds: number; onElapsed: () => void };

export enum PortBinding {
  AnyFree = 'any-free',
  Fixed = 'fixed',
}

export type LoopbackPortBinding = { kind: PortBinding.AnyFree } | { kind: PortBinding.Fixed; port: number };

export type LoopbackListener = (input: {
  lifetime: LoopbackListenerLifetime;
  binding: LoopbackPortBinding;
  onRequest: (request: LoopbackRequest) => Promise<LoopbackReply>;
}) => Promise<LoopbackServer>;
