export type LoopbackReply = { status: number; text: string };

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
