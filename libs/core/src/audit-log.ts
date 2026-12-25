import type { RecentRead, AuditEntry } from './types/audit-log.types';
import type { AgentRole } from './contract';

import type { Tool } from './tool';
import type { WriteOperation } from './types/unit-of-work.types';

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
