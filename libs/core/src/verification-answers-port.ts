import type { VerificationDecision } from './verifier-port';
import type { VerificationLanguage } from './verification-language';
import type { VerificationDecodeStatus } from './verification-answers';

type VerificationAnswers = Record<string, unknown>;

type VerificationAnswerCall = { answers: VerificationAnswers; costUsd: number; durationMs: number };

type VerificationDecodeOutcome =
  | { status: VerificationDecodeStatus.Decoded; decision: VerificationDecision }
  | { status: VerificationDecodeStatus.Undecodable; detail: string };

export type VerificationAnswerCaller = {
  call: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<VerificationAnswerCall>;
  estimateCostUsd: ({ text, language }: { text: string; language: VerificationLanguage }) => number;
  decode: ({ answers }: { answers: VerificationAnswers }) => VerificationDecodeOutcome;
};
