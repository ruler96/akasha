import { JEV_ERROR_EXCERPT_MAX_LENGTH } from '../constants';
import { decisionWithinLimit, isJevRefusal, runJev } from './jev-client';
import type { JevTransport } from '../types/jev-client.types';
import { buildJevBody, decideByJev } from './jev';
import { failureKindOfError } from './jev-failure';
import { jevCostUsd, TypeSafeStatusError } from './typesafe';
import { estimateVerifyUsd, verificationRequestCostUsd } from './verification-cost';
import type { VerifiableItem } from '../types/verification-cost.types';
import { z } from 'zod';
import {
  VerificationVerdictStatus,
  ProviderFailureKind,
  sanitizeTextOf,
  sliceTextOf,
  type VerificationLanguage,
  type VerificationVerdict,
  type PaidCallRecorder,
  type Verifier,
  type VerificationAttempt,
  type Clock,
  VERIFICATION_QUESTION_TEXTS,
  VERIFIER_UNAVAILABLE_MESSAGE,
  VerificationDecodeStatus,
  type VerificationAnswerCaller,
} from '@akasha/core';

export function typeSafeVerificationAttemptOf({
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
}): VerificationAttempt {
  return ({ text, language, characterLimit }) => verdictOf({ text, language, characterLimit, key, urlOf, clock, fetcher, recordPaidCall });
}

export function typeSafeVerifierCostsOf(): Pick<Verifier, 'estimateCostUsd' | 'costOfUsage'> {
  return {
    estimateCostUsd: ({ texts, language }) => verificationRequestCostUsd({ texts, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
    costOfUsage: ({ inputTokens }) => jevCostUsd({ inputTokens }),
  };
}

type VerificationFailure = Omit<Extract<VerificationVerdict, { status: VerificationVerdictStatus.Failed }>, 'status'>;

async function verdictOf({
  text,
  language,
  characterLimit,
  key,
  urlOf,
  clock,
  fetcher,
  recordPaidCall,
}: {
  text: string;
  language: VerificationLanguage;
  characterLimit: number;
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
}): Promise<VerificationVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null, retryAfterMilliseconds: null });
  const transport: JevTransport = { url: urlOf(), clock, fetcher };
  try {
    const decision = await decisionWithinLimit({
      text,
      key,
      questionTexts: VERIFICATION_QUESTION_TEXTS[language],
      transport,
      characterLimit,
      recordPaidCall,
    });
    return { status: VerificationVerdictStatus.Decided, decision };
  } catch (error) {
    const failure = failureOf({ error });
    if (isJevRefusal(error)) return { status: VerificationVerdictStatus.Refused, message: error.message, ...failure };
    console.error(VERIFIER_UNAVAILABLE_MESSAGE, failure.failureKind, failure.detail);
    return failedVerdictOf(failure);
  }
}

function failureOf({ error }: { error: unknown }): VerificationFailure {
  return {
    failureKind: failureKindOfError({ error }),
    detail: detailOf({ error }),
    retryAfterMilliseconds: retryAfterMillisecondsOf({ error }),
  };
}

function failedVerdictOf({
  failureKind,
  detail,
  retryAfterMilliseconds,
}: {
  failureKind: ProviderFailureKind;
  detail: string | null;
  retryAfterMilliseconds: number | null;
}): VerificationVerdict {
  return { status: VerificationVerdictStatus.Failed, failureKind, detail, retryAfterMilliseconds };
}

function retryAfterMillisecondsOf({ error }: { error: unknown }): number | null {
  if (!(error instanceof TypeSafeStatusError)) return null;
  return error.retryAfterMilliseconds;
}

function detailOf({ error }: { error: unknown }): string | null {
  if (!(error instanceof TypeSafeStatusError)) return null;
  if (error.detail === null) return null;
  return sanitizeTextOf({ text: sliceTextOf({ text: error.detail, length: JEV_ERROR_EXCERPT_MAX_LENGTH }) });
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
