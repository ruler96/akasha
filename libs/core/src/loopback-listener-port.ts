import type { LoopbackRequest } from './types/loopback-listener.types';
import type { LoopbackListenerLifetime, LoopbackPortBinding, LoopbackReply } from './types/loopback-listener.types';

type LoopbackServer = { port: number; close: () => void };

export type LoopbackListener = (input: {
  lifetime: LoopbackListenerLifetime;
  binding: LoopbackPortBinding;
  onRequest: (request: LoopbackRequest) => Promise<LoopbackReply>;
}) => Promise<LoopbackServer>;
