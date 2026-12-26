import type { JsonResponseSchema } from './edge-extractor-port';

export enum EdgeCompletionReplyKind {
  Answered = 'answered',
  Unreachable = 'unreachable',
}

export type EdgeCompletionRequest = {
  instructions: string;
  text: string;
  responseSchema: JsonResponseSchema;
  maxTokens: number;
};

export type EdgeCompletionReply =
  | { kind: EdgeCompletionReplyKind.Answered; status: number; text: string }
  | { kind: EdgeCompletionReplyKind.Unreachable; timedOut: boolean };

export type EdgeCompletionPort = {
  model: string;
  complete: (request: EdgeCompletionRequest) => Promise<EdgeCompletionReply>;
};
