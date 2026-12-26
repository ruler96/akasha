import { decisionWithinLimit, runJev } from './jev-client';
import { buildJevBody, decideByJev } from './jev';
import { faultOf } from './jev-failure';
import { jevCostUsd } from './typesafe';
import { estimateVerifyUsd, verificationRequestCostUsd } from './verification-cost';
import type { VerifiableItem } from './types/verification-cost.types';
import { z } from 'zod';
import {
  VerificationCallStatus,
  VerificationFaultCause,
  type PaidCallRecorder,
  type Verifier,
  type VerificationCallPort,
  type Clock,
  VERIFICATION_QUESTION_TEXTS,
  VerificationDecodeStatus,
  type VerificationAnswerCaller,
} from '@akasha/core';

export function typeSafeVerificationCallOf({
  key,
  urlOf,
  clock,
  fetcher,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
}): VerificationCallPort {
  return async ({ text, language, characterLimit }) => {
    if (key === null) return { status: VerificationCallStatus.Faulted, fault: { cause: VerificationFaultCause.NotConfigured } };
    try {
      const decision = await decisionWithinLimit({
        text,
        key,
        questionTexts: VERIFICATION_QUESTION_TEXTS[language],
        transport: { url: urlOf(), clock, fetcher },
        characterLimit,
        recordPaidCall,
      });
      return { status: VerificationCallStatus.Decided, decision };
    } catch (error) {
      return { status: VerificationCallStatus.Faulted, fault: faultOf({ error }) };
    }
  };
}

export function typeSafeVerifierCostsOf(): Pick<Verifier, 'estimateCostUsd' | 'costOfUsage'> {
  return {
    estimateCostUsd: ({ texts, language }) => verificationRequestCostUsd({ texts, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
    costOfUsage: ({ inputTokens }) => jevCostUsd({ inputTokens }),
  };
}

export function typeSafeAnswerCallerOf({
  keyOf,
  url,
  clock,
  fetcher,
  recordPaidCall,
}: {
  keyOf: () => string;
  url: string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
}): VerificationAnswerCaller {
  return {
    call: async ({ text, language }) => {
      const response = await runJev({
        body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
        key: keyOf(),
        transport: { url, clock, fetcher },
        recordPaidCall,
      });
      return { answers: response.answers, costUsd: response.costUsd, durationMs: response.durationMs };
    },
    estimateCostUsd: ({ text, language }) =>
      verificationRequestCostUsd({ texts: [text], questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
    decode: ({ answers }) => {
      try {
        return { status: VerificationDecodeStatus.Decoded, decision: decideByJev({ answers }) };
      } catch (error) {
        if (!(error instanceof z.ZodError)) throw error;
        return { status: VerificationDecodeStatus.Undecodable, detail: error.message };
      }
    },
  };
}

export function typeSafeVerifyCostEstimatorOf(): ({ items }: { items: VerifiableItem[] }) => number {
  return ({ items }) => estimateVerifyUsd({ items });
}
