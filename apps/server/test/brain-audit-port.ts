export type ReadAuditEntry = { tool: string; count: number };

export type AuditEntry = { actor: string; detail: string };

export type AuditAction = { actor: string; action: string; detail: string };

export type BrainAuditPort = {
  lastReadAudit(): Promise<ReadAuditEntry | null>;
  latestReadAuditsOfTool({ tool, limit }: { tool: string; limit: number }): Promise<ReadAuditEntry[]>;
  readAuditsOfTool({ tool }: { tool: string }): Promise<ReadAuditEntry[]>;
  everyReadAudit(): Promise<Record<string, unknown>[]>;
  auditEntries({ action }: { action: string }): Promise<AuditEntry[]>;
  auditCountOfAction({ action }: { action: string }): Promise<number>;
  auditOfAction({ action }: { action: string }): Promise<AuditAction[]>;
  auditDetailsOfTarget({ targetId }: { targetId: string }): Promise<{ detail: string }[]>;
  backdateAuditOfAction({ action, happenedAt }: { action: string; happenedAt: string }): Promise<void>;
};
