import type { ClassificationResult } from '../classification';

export type VerifierItem = { id: string; answers: Record<string, unknown>; invalid: boolean };

export type ExecutedItem = {
  id: string;
  prediction: ClassificationResult | null;
  answers: Record<string, unknown>;
  durationMs: number;
  costUsd: number;
};
