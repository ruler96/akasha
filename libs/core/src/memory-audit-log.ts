import type { AuditLog } from './audit-log-port';
import type { AuditEntry, RecentRead } from './types/audit-log.types';
import { memoryWriteOperationOf } from './unit-of-work';

export type MemoryAuditLog = AuditLog & { entries: AuditEntry[] };

type MemoryRead = RecentRead & { tool: string; clientId: string };

export function memoryAuditLog(): MemoryAuditLog {
  const reads: MemoryRead[] = [];
  const entries: AuditEntry[] = [];
  return {
    entries,
    recordRead: async ({ tool, clientId, at }) => {
      reads.push({ tool, clientId, happenedAt: at });
    },
    recentReads: async ({ tool, since, limit }) =>
      reads
        .filter((read) => read.tool === tool && read.happenedAt >= since)
        .sort((first, second) => Date.parse(first.happenedAt) - Date.parse(second.happenedAt))
        .slice(0, limit)
        .map(({ happenedAt }) => ({ happenedAt })),
    recordEntry: async ({ entry }) => {
      entries.push(entry);
    },
    auditOperation: ({ entry }) =>
      memoryWriteOperationOf({
        apply: () => {
          entries.push(entry);
        },
        revert: () => {
          entries.splice(entries.indexOf(entry), 1);
        },
      }),
  };
}
