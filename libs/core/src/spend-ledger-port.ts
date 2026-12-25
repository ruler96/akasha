export type SpendProvider = string;

export type SpendLedger = {
  spentOn: ({ provider, day }: { provider: SpendProvider; day: string }) => Promise<number>;
  totalSpentOn: ({ provider }: { provider: SpendProvider }) => Promise<number>;
  record: ({ provider, day, costUsd }: { provider: SpendProvider; day: string; costUsd: number }) => Promise<void>;
};

export type PaidCallRecorder = ({ costUsd }: { costUsd: number }) => Promise<void>;
