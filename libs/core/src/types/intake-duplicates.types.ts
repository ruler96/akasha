export type DuplicateSourceGroup = { key: string; sourceIds: string[]; boxSlugs: string[] };

export type DuplicateRecordGroup = { key: string; boxSlugs: string[] };

type DuplicateSection<Group> = { count: number; groups: Group[] };

export type IntakeDuplicateReport = {
  contentHashes: DuplicateSection<DuplicateSourceGroup>;
  externalReferences: DuplicateSection<DuplicateSourceGroup>;
  notImported: DuplicateSection<DuplicateRecordGroup>;
};
