export type MediaUploadPart = { partNumber: number; etag: string };

export type MediaTransferPort = {
  putSingle(input: { sha256: string; mime: string; bytes: Uint8Array<ArrayBuffer> }): Promise<void>;
  startUpload(input: { sha256: string; mime: string }): Promise<string>;
  putPart(input: { sha256: string; uploadId: string; partNumber: number; bytes: Uint8Array<ArrayBuffer> }): Promise<MediaUploadPart>;
  completeUpload(input: { sha256: string; uploadId: string; parts: MediaUploadPart[] }): Promise<void>;
  openMedia(input: { sha256: string; size: number }): Promise<ReadableStream<Uint8Array> | null>;
};

export class MediaUploadGoneError extends Error {}
