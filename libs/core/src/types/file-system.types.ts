import type { FileEntryKind } from '../file-system';

export type FileEntry = { name: string; kind: FileEntryKind };

export type FileStatus = { size: number; modifiedMilliseconds: number; mode: number };
