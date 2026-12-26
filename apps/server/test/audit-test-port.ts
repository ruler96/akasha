export type ReadAuditDetail = { role: string; clientId: string; tool: string; count: number };

export type WriteAuditEntry = { actor: string; action: string; tableName: string };

export type AuditDetail = { actor: string; detail: string };

export type AuditSummary = { action: string; target: string; detail: string };

export type AuditTestPort = {
  readAuditCount(): Promise<number>;
  lastReadAudit(): Promise<ReadAuditDetail>;
  lastWriteAuditOfAction({ action }: { action: string }): Promise<WriteAuditEntry>;
  readAuditColumnNames(): Promise<string[]>;
  readAuditRecords(): Promise<Record<string, unknown>[]>;
  auditDetailsOfAction({ action }: { action: string }): Promise<AuditDetail[]>;
  auditSummaries(): Promise<AuditSummary[]>;
};
