import { HttpMethod, PreparationInstanceStatus } from './enums';

export type PreparationInstance = { ownerId: string; sha256: string };

export type PreparationDestroyer = { destroy: (instance: PreparationInstance) => Promise<void> };

export type PreparedRenditionInfo = { name: string; mime: string; size: number };

type PageBatch = { nextPage: number | null; pageTotal: number };

export type PreparationStatus = {
  status: PreparationInstanceStatus;
  reason: string | null;
  note: string | null;
  pageBatch: PageBatch | null;
  renditions: PreparedRenditionInfo[];
};

export class TransientPreparationError extends Error {}

export interface MediaPreparationPort {
  upload(input: { instance: PreparationInstance; offset: number; mime: string; bytes: ArrayBuffer }): Promise<{ receivedBytes: number }>;
  start(input: { instance: PreparationInstance; mime: string; size: number; extractText: boolean; fromPage: number }): Promise<void>;
  status(input: { instance: PreparationInstance }): Promise<PreparationStatus | null>;
  tile(input: { instance: PreparationInstance; mime: string; size: number; bandCount: number }): Promise<PreparedRenditionInfo[]>;
  download(input: { instance: PreparationInstance; name: string; size: number }): Promise<ArrayBuffer>;
  cleanup(input: { instance: PreparationInstance }): Promise<void>;
}

export type PreparationRequester = {
  send: (request: {
    instance: PreparationInstance;
    url: string;
    method: HttpMethod;
    body?: BodyInit;
    headers?: HeadersInit;
  }) => Promise<Response>;
};

export function mediaPreparationPortOf<Namespace>({
  namespace,
  bindPort,
}: {
  namespace: Namespace | undefined;
  bindPort: (input: { namespace: Namespace }) => MediaPreparationPort;
}): MediaPreparationPort | null {
  if (namespace === undefined) return null;
  return bindPort({ namespace });
}
