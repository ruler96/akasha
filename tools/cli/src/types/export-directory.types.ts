import type { ExportRecordKind } from '@akasha/core';

type ManifestFile = { path: string; sha256: string; bytes: number };

export type Manifest = { counts: Record<ExportRecordKind, number>; files: ManifestFile[] };
