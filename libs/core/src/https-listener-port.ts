import type { HttpsReply, HttpsRequest, HttpsTlsOptions } from './types/https-listener.types';

export type HttpsListener = (input: {
  tls: HttpsTlsOptions;
  port: number;
  onRequest: (request: HttpsRequest) => Promise<HttpsReply>;
}) => Promise<{ port: number; close: () => void }>;
