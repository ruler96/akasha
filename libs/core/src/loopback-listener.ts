type LoopbackRequest = { url: URL; headerOf: (name: string) => string | null; text: string };
export type LoopbackReply = { status: number; text: string };
type LoopbackServer = { port: number; close: () => void };
export type LoopbackListener = (input: {
  timeoutMilliseconds: number;
  onRequest: (request: LoopbackRequest) => Promise<LoopbackReply>;
  onElapsed: () => void;
}) => Promise<LoopbackServer>;
