import type { GrantScope } from './boxes';

export const INTAKE_COUNT_FAILED_MESSAGE = 'Counting the duplicates returned no row';

export type DuplicateSourceGroup = { key: string; sourceIds: string[]; boxSlugs: string[] };
export type DuplicateRecordGroup = { key: string; boxSlugs: string[] };
export type DuplicateSection<Group> = { count: number; groups: Group[] };

export type IntakeDuplicateReport = {
  contentHashes: DuplicateSection<DuplicateSourceGroup>;
  externalReferences: DuplicateSection<DuplicateSourceGroup>;
  notImported: DuplicateSection<DuplicateRecordGroup>;
};

export type IntakeDuplicates = {
  report: ({ scope, limit }: { scope: GrantScope; limit: number }) => Promise<IntakeDuplicateReport>;
};
