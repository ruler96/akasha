import type { BoxScope } from './boxes.types';

export type DuplicateSourceGroup = { key: string; sourceIds: string[]; boxSlugs: string[] };

export type DuplicateRecordGroup = { key: string; boxSlugs: string[] };

type DuplicateSection<Group> = { count: number; groups: Group[] };

export type IntakeDuplicateReport = {
  contentHashes: DuplicateSection<DuplicateSourceGroup>;
  externalReferences: DuplicateSection<DuplicateSourceGroup>;
  notImported: DuplicateSection<DuplicateRecordGroup>;
};

export type IntakeDuplicates = {
  report: ({ boxScope, limit }: { boxScope: BoxScope; limit: number }) => Promise<IntakeDuplicateReport>;
};
