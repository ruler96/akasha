import type { AuditLog } from '../audit-log-port';
import type { AuditEntry } from './audit-log.types';

export type MemoryAuditLog = AuditLog & { entries: AuditEntry[] };
