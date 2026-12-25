import { DEFAULT_LOCALE } from './locale';
import { OutputTextKey, outputTextOf } from './output-text';

export type LockAcquisition = { waitedMilliseconds: number; isTakenOver: boolean };

export type SessionLock = { run: <Result>(work: (acquisition: LockAcquisition) => Promise<Result>) => Promise<Result> };

export class SessionLockBusyError extends Error {
  constructor() {
    super(outputTextOf({ key: OutputTextKey.SessionLockBusy, locale: DEFAULT_LOCALE }).text);
  }
}

export class SessionLockLostError extends Error {
  constructor({ cause }: { cause: unknown }) {
    super(outputTextOf({ key: OutputTextKey.SessionLockLost, locale: DEFAULT_LOCALE }).text, { cause });
  }
}
