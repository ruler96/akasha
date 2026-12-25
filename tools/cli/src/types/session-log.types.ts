import type { LockState, RefreshTimeout, KeychainWriteOutcome } from '../session-log';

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
