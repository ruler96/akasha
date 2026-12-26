import { type ProgressState } from './types/progress.types';

export type ProgressReporter = { update: (state: ProgressState) => void };
