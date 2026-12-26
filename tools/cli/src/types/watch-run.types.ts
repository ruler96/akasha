import type { WatchStore } from './watch-store.types';

export type WatchCycleOutcome = { store: WatchStore; recordFailure: string | null };
