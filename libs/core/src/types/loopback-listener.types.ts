import type { ListenerLifetime, PortBinding } from '../loopback-listener';

export type LoopbackRequest = {
  method: string;
  url: URL;
  headerOf: (name: string) => string | null;
  text: string;
  bytes: Uint8Array;
};

export type LoopbackReply = { status: number; text: string };

export type LoopbackListenerLifetime =
  { kind: ListenerLifetime.UntilClosed } | { kind: ListenerLifetime.TimesOut; timeoutMilliseconds: number; onElapsed: () => void };

export type LoopbackPortBinding = { kind: PortBinding.AnyFree } | { kind: PortBinding.Fixed; port: number };
