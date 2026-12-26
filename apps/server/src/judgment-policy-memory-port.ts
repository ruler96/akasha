export type JudgmentPolicyMemory = {
  lastKey: () => Promise<string | null>;
  remember: ({ key }: { key: string }) => Promise<void>;
};
