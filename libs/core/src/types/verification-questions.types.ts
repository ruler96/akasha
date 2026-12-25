import type { Domain, Sensitivity } from '../contract';

export type VerificationQuestionTexts = {
  domains: Record<Domain, string>;
  sensitivity: { instruction: string; criteria: Record<Sensitivity, string> };
  injection: string;
  commitment: string;
};
