import type { HttpsReplyKind } from '../https-listener';

export type HttpsTlsOptions = { certificate: string; privateKey: string };

export type HttpsRequest = { method: string; path: string; headers: Record<string, string>; body: Uint8Array };

export type HttpsReply =
  { kind: HttpsReplyKind.Answer; status: number; headers: Record<string, string>; body: Uint8Array } | { kind: HttpsReplyKind.Drop };
