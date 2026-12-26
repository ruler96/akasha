export type ReadAuditEntry = { tool: string; count: number };

export type ReadAuditPort = {
  latestEntries({ limit }: { limit: number }): Promise<ReadAuditEntry[]>;
  latestEntriesOfTool({ tool, limit }: { tool: string; limit: number }): Promise<ReadAuditEntry[]>;
  entriesOfTool({ tool }: { tool: string }): Promise<ReadAuditEntry[]>;
  everyRow(): Promise<Record<string, unknown>[]>;
};
