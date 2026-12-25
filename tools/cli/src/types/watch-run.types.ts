import type { WatchStore } from '../watch-store';

export type WatchCycleOutcome = { store: WatchStore; recordFailure: string | null };
