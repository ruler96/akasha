import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { auditStatement } from './role-queries';

export type NotImportedRow = {
  box: string;
  name: string;
  mime: string;
  size: number;
  reason: string;
  detail: string | null;
  sha256: string;
  recordedAt: string;
};

export type NotImportedRecord = {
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

export type NotImportedEntry = { record: NotImportedRecord; audit: Parameters<typeof auditStatement>[0] };

export type NotImportedRepository = {
  recordNotImported({ entries, purgeSince }: { entries: NotImportedEntry[]; purgeSince: string }): Promise<void>;
  notImportedPage({
    scope,
    since,
    limit,
    offset,
  }: {
    scope: GrantScope;
    since: string;
    limit: number;
    offset: number;
  }): Promise<NotImportedRow[]>;
  notImportedCount({ scope, since }: { scope: GrantScope; since: string }): Promise<number>;
};
