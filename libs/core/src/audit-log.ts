import type { AgentRole } from './contract';
import type { Tool } from './tool';

export type RecentRead = { happenedAt: string };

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
};
