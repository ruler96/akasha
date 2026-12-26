import type { CollectedPage } from './types/paged-collection.types';

export enum MediaBlobOutcomeKind {
  Stored = 'stored',
  Mismatch = 'mismatch',
  Failed = 'failed',
}

export enum MediaUploadOutcomeKind {
  Done = 'done',
  Failed = 'failed',
}

export type MediaBlobBody = ArrayBuffer | ReadableStream<Uint8Array> | null;

export type MediaBlobWriteOutcome =
  { kind: MediaBlobOutcomeKind.Stored; size: number } | { kind: MediaBlobOutcomeKind.Mismatch } | { kind: MediaBlobOutcomeKind.Failed };

export type MediaBlobObject = { body: ReadableStream<Uint8Array>; size: number; mime: string | null };

type MediaUploadedPart = { partNumber: number; etag: string };

type MediaUploadFailure = { kind: MediaUploadOutcomeKind.Failed; errorCode: number | null };

type MediaStorageUploadFailure = { kind: MediaUploadOutcomeKind.Failed; message: string | null };

type MediaPartOutcome = { kind: MediaUploadOutcomeKind.Done; part: MediaUploadedPart } | MediaUploadFailure;

export type MediaUploadStepOutcome = { kind: MediaUploadOutcomeKind.Done } | MediaUploadFailure;

export type MediaStoragePartOutcome = { kind: MediaUploadOutcomeKind.Done; part: MediaUploadedPart } | MediaStorageUploadFailure;

export type MediaStorageStepOutcome = { kind: MediaUploadOutcomeKind.Done } | MediaStorageUploadFailure;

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

interface MediaUploadStaging {
  startUpload(input: { sha256: string; mime: string }): Promise<string>;
  openStaged(input: { sha256: string }): Promise<MediaBlobObject | null>;
  deleteStaged(input: { sha256: string }): Promise<void>;
}

interface MediaUploadSession extends MediaUploadStaging {
  uploadPart(input: { sha256: string; uploadId: string; partNumber: number; body: ReadableStream<Uint8Array> }): Promise<MediaPartOutcome>;
  completeUpload(input: { sha256: string; uploadId: string; parts: MediaUploadedPart[] }): Promise<MediaUploadStepOutcome>;
  abortUpload(input: { sha256: string; uploadId: string }): Promise<MediaUploadStepOutcome>;
}

export type MediaBlobStore = MediaBlobReader & MediaBlobWriter & MediaBlobErasure & MediaUploadSession;

export type MediaBlobPutOutcome =
  { kind: MediaBlobOutcomeKind.Stored; size: number } | { kind: MediaBlobOutcomeKind.Failed; message: string | null };

export type MediaBlobStorage = {
  open(input: { key: string }): Promise<MediaBlobObject | null>;
  read(input: { key: string }): Promise<ArrayBuffer | null>;
  readRange(input: { key: string; offset: number; length: number }): Promise<ArrayBuffer | null>;
  put(input: { key: string; sha256: string; mime: string; body: MediaBlobBody }): Promise<MediaBlobPutOutcome>;
  keysPage(input: { prefix: string; cursor: string | null }): Promise<CollectedPage<string>>;
  deleteKeys(input: { keys: string[] }): Promise<void>;
  startUpload(input: { key: string; mime: string }): Promise<string>;
  uploadPart(input: {
    key: string;
    uploadId: string;
    partNumber: number;
    body: ReadableStream<Uint8Array>;
  }): Promise<MediaStoragePartOutcome>;
  completeUpload(input: { key: string; uploadId: string; parts: MediaUploadedPart[] }): Promise<MediaStorageStepOutcome>;
  abortUpload(input: { key: string; uploadId: string }): Promise<MediaStorageStepOutcome>;
};
