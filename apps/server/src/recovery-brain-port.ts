export type RecoveryBrain = {
  bookmark: () => Promise<string>;
  armRestore: ({ bookmark }: { bookmark: string }) => Promise<void>;
  restart: () => Promise<void>;
};
