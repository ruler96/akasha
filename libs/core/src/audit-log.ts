import type { AgentRole, Domain, Sensitivity } from './contract';
import type { AuditedTable } from './graph-enums';
import type { MediaExtractionAction } from './media-extraction';
import type { Tool } from './tool';
import type { WriteOperation } from './unit-of-work';

export type RecentRead = { happenedAt: string };

export type AuditEntry = {
  role: AgentRole;
  action: Tool | MediaExtractionAction;
  table: AuditedTable;
  target: string;
  detail: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  at: string;
};

export type AuditLog = {
  recordRead({
    role,
    clientId,
    tool,
    count,
    at,
  }: {
    role: AgentRole;
    clientId: string;
    tool: Tool;
    count: number;
    at: string;
  }): Promise<void>;
  recentReads({ tool, since, limit }: { tool: Tool; since: string; limit: number }): Promise<RecentRead[]>;
  recordEntry({ entry }: { entry: AuditEntry }): Promise<void>;
  auditOperation({ entry }: { entry: AuditEntry }): WriteOperation;
};
