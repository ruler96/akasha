import type { WatchState } from './watch-store.types';

export type WatchCycleOutcome = { store: WatchState; recordFailure: string | null };
