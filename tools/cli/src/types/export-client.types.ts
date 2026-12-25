import type { ExportFormat, ExportRecordKind } from '@akasha/core';
import type { ExportedRecord } from '@akasha/client';

export type ExportedBrain = { format: ExportFormat; records: ExportedRecord[]; counts: Record<ExportRecordKind, number> };
export type KindCounts = Record<ExportRecordKind, number>;
export type ExportTally = { announced: KindCounts; received: KindCounts };

import { type ExportedPage } from '@akasha/client';

export type FetchedPage = { page: ExportedPage; limit: number };
