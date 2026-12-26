import type { AgentRole, Domain, Sensitivity } from '../contract';
import type { AuditedTable } from '../graph-enums';
import type { MediaExtractionAction } from '../media-extraction';
import type { Tool } from '../tool';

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
