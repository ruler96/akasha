import type { Domain } from './contract';
import type { VerificationDecodeStatus } from './verification-answers';
import type { VerificationLanguage } from './verification-language';
import type { SensitivityJudgment } from './types/verification-decision.types';
import type { VerificationCallFault } from './types/verification-fault.types';

export type VerificationAnswerFacts = {
  domainProbabilities: Record<Domain, number>;
  sensitivity: SensitivityJudgment;
  injectionProbability: number;
  commitmentProbability: number;
};

type VerificationCallAnswers = { answers: Record<string, unknown>; inputTokens: number; durationMs: number };

type VerificationFactsOutcome =
  | { status: VerificationDecodeStatus.Decoded; facts: VerificationAnswerFacts }
  | { status: VerificationDecodeStatus.Undecodable; detail: string };

export type VerificationCallPort = {
  pricePerMillionUsd: number;
  call: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<VerificationCallAnswers>;
  faultOf: ({ error }: { error: unknown }) => VerificationCallFault;
  decode: ({ answers }: { answers: Record<string, unknown> }) => VerificationFactsOutcome;
  estimateInputTokens: ({ text, language }: { text: string; language: VerificationLanguage }) => number;
};

export type VerificationCostPort = Pick<VerificationCallPort, 'pricePerMillionUsd' | 'estimateInputTokens'>;
