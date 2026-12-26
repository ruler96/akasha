import type { AuditLog } from '../audit-log-port';
import type { AuditEntry } from './audit-log.types';
import type { RecentRead } from './audit-log.types';

export type MemoryAuditLog = AuditLog & { entries: AuditEntry[] };

export type MemoryRead = RecentRead & { tool: string; clientId: string };
