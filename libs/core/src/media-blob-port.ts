export enum MediaBlobOutcomeKind {
  Stored = 'stored',
  Mismatch = 'mismatch',
  Failed = 'failed',
}

export enum MediaUploadOutcomeKind {
  Done = 'done',
  Retryable = 'retryable',
  Refused = 'refused',
}

export type MediaBlobBody = ArrayBuffer | ReadableStream<Uint8Array> | null;

export type MediaBlobWriteOutcome =
  { kind: MediaBlobOutcomeKind.Stored; size: number } | { kind: MediaBlobOutcomeKind.Mismatch } | { kind: MediaBlobOutcomeKind.Failed };

export type MediaBlobObject = { body: ReadableStream<Uint8Array>; size: number; mime: string | null };

type MediaUploadedPart = { partNumber: number; etag: string };

export type MediaPartOutcome =
  | { kind: MediaUploadOutcomeKind.Done; part: MediaUploadedPart }
  | { kind: MediaUploadOutcomeKind.Retryable }
  | { kind: MediaUploadOutcomeKind.Refused };

export type MediaUploadStepOutcome =
  { kind: MediaUploadOutcomeKind.Done } | { kind: MediaUploadOutcomeKind.Retryable } | { kind: MediaUploadOutcomeKind.Refused };

export interface MediaBlobReader {
  open(input: { sha256: string }): Promise<MediaBlobObject | null>;
  read(input: { sha256: string }): Promise<ArrayBuffer | null>;
  readRange(input: { sha256: string; offset: number; length: number }): Promise<ArrayBuffer | null>;
}

export interface MediaBlobWriter {
  write(input: { sha256: string; mime: string; body: MediaBlobBody }): Promise<MediaBlobWriteOutcome>;
}

interface MediaBlobErasure {
  count(): Promise<number>;
  deleteAll(): Promise<number>;
}

interface MediaUploadSession {
  startUpload(input: { sha256: string; mime: string }): Promise<string>;
  uploadPart(input: { sha256: string; uploadId: string; partNumber: number; body: ReadableStream<Uint8Array> }): Promise<MediaPartOutcome>;
  completeUpload(input: { sha256: string; uploadId: string; parts: MediaUploadedPart[] }): Promise<MediaUploadStepOutcome>;
  openStaged(input: { sha256: string }): Promise<MediaBlobObject | null>;
  deleteStaged(input: { sha256: string }): Promise<void>;
  abortUpload(input: { sha256: string; uploadId: string }): Promise<MediaUploadStepOutcome>;
}

export type MediaBlobStore = MediaBlobReader & MediaBlobWriter & MediaBlobErasure & MediaUploadSession;
