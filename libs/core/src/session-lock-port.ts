export type LockAcquisition = { waitedMilliseconds: number; isTakenOver: boolean };

export type SessionLock = { run: <Result>(work: (acquisition: LockAcquisition) => Promise<Result>) => Promise<Result> };
