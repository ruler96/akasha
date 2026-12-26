import type { NotImportedRow } from './types/not-imported-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { Domain, Sensitivity } from './contract';
import type { AuditEntry } from './types/audit-log.types';

type NotImportedRecord = {
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  sha256: string;
  name: string;
  mime: string;
  size: number;
  reason: string;
  detail: string | null;
  at: string;
};

type NotImportedEntry = { record: NotImportedRecord; audit: AuditEntry };

export type NotImportedRepository = {
  recordNotImported({ entries, purgeSince }: { entries: NotImportedEntry[]; purgeSince: string }): Promise<void>;
  notImportedPage({
    boxScope,
    since,
    limit,
    offset,
  }: {
    boxScope: BoxScope;
    since: string;
    limit: number;
    offset: number;
  }): Promise<NotImportedRow[]>;
  notImportedCount({ boxScope, since }: { boxScope: BoxScope; since: string }): Promise<number>;
};
