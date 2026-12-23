import type { AuditEntry } from './audit-log';
import type { MediaType } from './contract';
import type { SqlStatement } from './sql-database';

export type ReadableSourceRow = {
  sourceId: string;
  title: string;
  box: string;
  mediaType: MediaType;
  originalDate: string | null;
  occurredAt: string | null;
  ingestedAt: string;
  url: string | null;
  supersededBy: string | null;
  partOfSourceId: string | null;
  partIndex: number | null;
  injectionSuspected: number;
  text: string | null;
};

export type SourceMediaRow = { sha256: string; mime: string; size: number };

export function searchRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Search rate limit reached; try again in ${retryAfterSeconds} seconds`;
}

export function auditStatement({ role, action, table, target, detail, domain, sensitivity, boxId, at }: AuditEntry): SqlStatement {
  return {
    sql: 'INSERT INTO audit (happened_at, actor, action, target_table, target_id, detail, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    params: [at, role, action, table, target, detail, domain, sensitivity, boxId],
  };
}
