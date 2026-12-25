import type { OutputTextKey } from '@akasha/core';
import type { ProgressUnit } from '../progress';

export type ProgressState = {
  phase: OutputTextKey;
  phaseValues?: Record<string, string | number>;
  unit: ProgressUnit;
  done: number;
  total: number | null;
  alreadyDone: number;
};

export type ProgressReporter = { update: (state: ProgressState) => void };
