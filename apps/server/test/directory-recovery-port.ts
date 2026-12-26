export type RecoveryEventRow = {
  kind: string;
  status: string;
  failure: string | null;
  bookmark: string;
  reason: string;
  requested_by: string;
};

export type DirectoryRecoveryPort = {
  recoveryEventRows({ ownerId }: { ownerId: string }): Promise<RecoveryEventRow[]>;
};
