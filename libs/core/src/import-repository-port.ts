import type { CurrentSource, ProposedBySource, AcceptSelection } from './types/import-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { AuditEntry } from './types/audit-log.types';

export type ImportRepository = {
  currentSourceByReference({ boxId, externalReference }: { boxId: number; externalReference: string }): Promise<CurrentSource | null>;
  proposedBySource({ boxScope, selection }: { boxScope: BoxScope; selection: AcceptSelection }): Promise<ProposedBySource[]>;
  acceptProposed({ boxScope, selection, audits }: { boxScope: BoxScope; selection: AcceptSelection; audits: AuditEntry[] }): Promise<void>;
};
