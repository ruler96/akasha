export type ReadAuditEntry = { tool: string; count: number };

export type AuditEntry = { actor: string; detail: string };

export type BrainAuditPort = {
  lastReadAudit(): Promise<ReadAuditEntry | null>;
  auditEntries({ action }: { action: string }): Promise<AuditEntry[]>;
};
