import type { AgentRole, Tool } from '@akasha/core';

export type ReadAuditRow = { tool: string; count: number };

export type EnrichmentQueueRow = { itemId: string; status: string };

export type BrainInspectionPort = {
  readAuditRows({ tools, role }: { tools: Tool[]; role: AgentRole }): Promise<ReadAuditRow[]>;
  enrichmentQueueRows({ title }: { title: string }): Promise<EnrichmentQueueRow[]>;
  backdateHandoff({ handoffId, createdAt }: { handoffId: number; createdAt: string }): Promise<void>;
};
