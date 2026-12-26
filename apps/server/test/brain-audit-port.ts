export type ReadAuditEntry = { tool: string; count: number };

export type AuditEntry = { actor: string; detail: string };

export type BrainAuditPort = {
  lastReadAudit(): Promise<ReadAuditEntry | null>;
  latestReadAuditsOfTool({ tool, limit }: { tool: string; limit: number }): Promise<ReadAuditEntry[]>;
  readAuditsOfTool({ tool }: { tool: string }): Promise<ReadAuditEntry[]>;
  everyReadAudit(): Promise<Record<string, unknown>[]>;
  auditEntries({ action }: { action: string }): Promise<AuditEntry[]>;
};
