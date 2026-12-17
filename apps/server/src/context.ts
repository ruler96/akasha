import type { ConnectionCapability } from './connection-capability';
import type { GrantScope, JevLanguage, SqlDatabase } from '@akasha/core';

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  typesafeKey: string | null;
  jevLanguage: JevLanguage;
  connection: ConnectionCapability;
};
