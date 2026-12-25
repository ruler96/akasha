import type { MediaLocationKind } from '../media-file';

export type MediaLocation = { kind: MediaLocationKind.File; path: string } | { kind: MediaLocationKind.Memory; bytes: Buffer<ArrayBuffer> };
