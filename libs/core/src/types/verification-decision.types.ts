import type { Sensitivity } from '../contract';

export type SensitivityJudgment = { choice: Sensitivity; probabilities: Record<Sensitivity, number> };
