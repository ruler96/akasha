export enum LockState {
  Held = 'held',
  TakenOver = 'taken-over',
}

export enum KeychainWriteOutcome {
  Ok = 'ok',
  Failed = 'failed',
  Skipped = 'skipped',
}

export enum RefreshTimeout {
  Timeout = 'timeout',
}

export type AttemptFacts = {
  lockWaitMilliseconds: number;
  lockState: LockState;
  answer: number | RefreshTimeout | null;
  keychainWrite: KeychainWriteOutcome;
  elapsedMilliseconds: number;
};

export type SessionLog = {
  append: (facts: AttemptFacts) => Promise<void>;
  tail: (target: { lines: number }) => Promise<string[]>;
};

export const DISCARDING_SESSION_LOG: SessionLog = {
  append: async () => undefined,
  tail: async () => [],
};
