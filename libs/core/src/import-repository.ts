import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { auditStatement } from './role-queries';

export type CurrentSource = { id: string; contentHash: string };

export type ProposedBySource = {
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  facts: number;
  relationships: number;
};

export type AcceptSelection = { sourceIds: string[]; externalReferencePrefix: string | null };

export type ImportRepository = {
  currentSourceByReference({ boxId, externalReference }: { boxId: number; externalReference: string }): Promise<CurrentSource | null>;
  proposedBySource({ scope, selection }: { scope: GrantScope; selection: AcceptSelection }): Promise<ProposedBySource[]>;
  acceptProposed({
    scope,
    selection,
    audits,
  }: {
    scope: GrantScope;
    selection: AcceptSelection;
    audits: Parameters<typeof auditStatement>[0][];
  }): Promise<void>;
};
