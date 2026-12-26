export type NotImportedTestPort = {
  backdateRecord({ sha256, recordedAt }: { sha256: string; recordedAt: string }): Promise<void>;
  recordCount({ sha256 }: { sha256: string }): Promise<number>;
};
