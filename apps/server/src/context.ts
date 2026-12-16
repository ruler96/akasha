import type { AgentRole, JevLanguage, SqlDatabase } from '@akasha/core';

export type RoleContext = {
  role: AgentRole;
  clientId: string;
  database: SqlDatabase;
  typesafeKey: string | null;
  jevLanguage: JevLanguage;
};
