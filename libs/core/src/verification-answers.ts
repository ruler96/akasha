import type { VerificationDecision } from './verifier-port';
import type { VerificationLanguage } from './verification-language';

type VerificationAnswers = Record<string, unknown>;

type VerificationAnswerCall = { answers: VerificationAnswers; costUsd: number; durationMs: number };

export enum VerificationDecodeStatus {
  Decoded = 'Decoded',
  Undecodable = 'Undecodable',
}

type VerificationDecodeOutcome =
  | { status: VerificationDecodeStatus.Decoded; decision: VerificationDecision }
  | { status: VerificationDecodeStatus.Undecodable; detail: string };

export type VerificationAnswerCaller = {
  call: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<VerificationAnswerCall>;
  estimateCostUsd: ({ text, language }: { text: string; language: VerificationLanguage }) => number;
  decode: ({ answers }: { answers: VerificationAnswers }) => VerificationDecodeOutcome;
};
