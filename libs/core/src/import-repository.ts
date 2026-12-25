import type { CurrentSource, ProposedBySource, AcceptSelection } from './types/import-repository.types';
import type { GrantScope } from './types/boxes.types';

import type { AuditEntry } from './types/audit-log.types';

export type ImportRepository = {
  currentSourceByReference({ boxId, externalReference }: { boxId: number; externalReference: string }): Promise<CurrentSource | null>;
  proposedBySource({ scope, selection }: { scope: GrantScope; selection: AcceptSelection }): Promise<ProposedBySource[]>;
  acceptProposed({ scope, selection, audits }: { scope: GrantScope; selection: AcceptSelection; audits: AuditEntry[] }): Promise<void>;
};
