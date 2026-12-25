import { type ExportedPage } from '@akasha/client';
import { ExportRecordKind } from '@akasha/core';

export type KindCounts = Record<ExportRecordKind, number>;

export type FetchedPage = { page: ExportedPage; limit: number };
