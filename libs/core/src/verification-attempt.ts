import { CHARACTERS_PER_TOKEN, VERIFIER_CHARACTER_LIMIT, VERIFIER_ERROR_EXCERPT_MAX_LENGTH } from './constants';
import { ProviderFailureKind } from './provider-failure';
import { tokensCostUsd } from './spend-ledger';
import type { PaidCallRecorder } from './spend-ledger-port';
import { sanitizeTextOf, sliceTextOf } from './text-parts';
import type { VerificationCallFault } from './types/verification-fault.types';
import { VerificationDecodeStatus } from './verification-answers';
import type { VerificationAnswerCaller } from './verification-answers-port';
import type { VerificationCallPort, VerificationCostPort } from './verification-call-port';
import { verificationDecisionOf } from './verification-decision';
import { failureKindOfFault, refusalOf, VerificationFaultCause } from './verification-fault';
import type { VerificationLanguage } from './verification-language';
import { VERIFIER_UNAVAILABLE_MESSAGE } from './verifier-messages';
import { verifierInputTokensOf } from './verifier-cost';
import { VerificationVerdictStatus, type VerificationAttempt, type VerificationVerdict, type Verifier } from './verifier-port';

type VerificationFailure = Omit<Extract<VerificationVerdict, { status: VerificationVerdictStatus.Failed }>, 'status'>;

export function verifierCallEstimatedCostUsd({ pricePerMillionUsd }: { pricePerMillionUsd: number }): number {
  return tokensCostUsd({ tokenCount: VERIFIER_CHARACTER_LIMIT / CHARACTERS_PER_TOKEN, pricePerMillionUsd });
}

async function paidCallOf({
  port,
  recordPaidCall,
  text,
  language,
}: {
  port: VerificationCallPort;
  recordPaidCall: PaidCallRecorder;
  text: string;
  language: VerificationLanguage;
}) {
  const response = await port.call({ text, language }).catch(async (error: unknown) => {
    await recordPaidCall({ costUsd: verifierCallEstimatedCostUsd({ pricePerMillionUsd: port.pricePerMillionUsd }) });
    throw error;
  });
  const costUsd = tokensCostUsd({ tokenCount: response.inputTokens, pricePerMillionUsd: port.pricePerMillionUsd });
  await recordPaidCall({ costUsd });
  return { ...response, costUsd };
}

function detailOf({ fault }: { fault: VerificationCallFault }): string | null {
  if (fault.cause !== VerificationFaultCause.Status) return null;
  if (fault.detail === null) return null;
  return sanitizeTextOf({ text: sliceTextOf({ text: fault.detail, length: VERIFIER_ERROR_EXCERPT_MAX_LENGTH }) });
}

function failureOf({ fault }: { fault: VerificationCallFault }): VerificationFailure {
  return {
    failureKind: failureKindOfFault({ fault }),
    detail: detailOf({ fault }),
    retryAfterMilliseconds: fault.cause === VerificationFaultCause.Status ? fault.retryAfterMilliseconds : null,
  };
}

function failedVerdictOf({ failure }: { failure: VerificationFailure }): VerificationVerdict {
  return { status: VerificationVerdictStatus.Failed, ...failure };
}

function unavailableVerdictOf({ failure }: { failure: VerificationFailure }): VerificationVerdict {
  console.error(VERIFIER_UNAVAILABLE_MESSAGE, failure.failureKind, failure.detail);
  return failedVerdictOf({ failure });
}

async function verdictOf({
  port,
  recordPaidCall,
  text,
  language,
}: {
  port: VerificationCallPort;
  recordPaidCall: PaidCallRecorder;
  text: string;
  language: VerificationLanguage;
}): Promise<VerificationVerdict> {
  try {
    const { answers } = await paidCallOf({ port, recordPaidCall, text, language });
    const outcome = port.decode({ answers });
    if (outcome.status === VerificationDecodeStatus.Undecodable) {
      return unavailableVerdictOf({ failure: failureOf({ fault: { cause: VerificationFaultCause.Malformed } }) });
    }
    return { status: VerificationVerdictStatus.Decided, decision: verificationDecisionOf(outcome.facts) };
  } catch (error) {
    const fault = port.faultOf({ error });
    const failure = failureOf({ fault });
    const refusal = refusalOf({ fault });
    if (refusal !== null) return { status: VerificationVerdictStatus.Refused, message: refusal.message, ...failure };
    return unavailableVerdictOf({ failure });
  }
}

export function verificationAttemptOf({
  key,
  portOf,
  recordPaidCall,
}: {
  key: string | null;
  portOf: ({ key }: { key: string }) => VerificationCallPort;
  recordPaidCall: PaidCallRecorder;
}): VerificationAttempt {
  return async ({ text, language, characterLimit }) => {
    if (key === null) {
      return failedVerdictOf({ failure: { failureKind: ProviderFailureKind.NotConfigured, detail: null, retryAfterMilliseconds: null } });
    }
    const preparedText = sanitizeTextOf({ text: sliceTextOf({ text, length: characterLimit }) });
    return verdictOf({ port: portOf({ key }), recordPaidCall, text: preparedText, language });
  };
}

function requestCostUsd({ port, text, language }: { port: VerificationCostPort; text: string; language: VerificationLanguage }): number {
  const preparedText = sanitizeTextOf({ text: sliceTextOf({ text, length: VERIFIER_CHARACTER_LIMIT }) });
  return tokensCostUsd({
    tokenCount: port.estimateInputTokens({ text: preparedText, language }),
    pricePerMillionUsd: port.pricePerMillionUsd,
  });
}

export function verifierCostsOf({ port }: { port: VerificationCostPort }): Pick<Verifier, 'estimateCostUsd' | 'costOfUsage'> {
  return {
    estimateCostUsd: ({ texts, language }) =>
      texts.map((text) => requestCostUsd({ port, text, language })).reduce((sum, cost) => sum + cost, 0),
    costOfUsage: ({ inputTokens }) => tokensCostUsd({ tokenCount: inputTokens, pricePerMillionUsd: port.pricePerMillionUsd }),
  };
}

export function verifyCostEstimatorOf({
  pricePerMillionUsd,
}: {
  pricePerMillionUsd: number;
}): ({ items }: { items: { verify: boolean; textLength: number }[] }) => number {
  return ({ items }) => {
    const inputTokens = items
      .filter((item) => item.verify)
      .map((item) => verifierInputTokensOf({ textLength: item.textLength }))
      .reduce((sum, tokens) => sum + tokens, 0);
    return tokensCostUsd({ tokenCount: inputTokens, pricePerMillionUsd });
  };
}

export function verificationAnswerCallerOf({
  port,
  recordPaidCall,
}: {
  port: VerificationCallPort;
  recordPaidCall: PaidCallRecorder;
}): VerificationAnswerCaller {
  const costs = verifierCostsOf({ port });
  return {
    call: async ({ text, language }) => {
      const { answers, costUsd, durationMs } = await paidCallOf({ port, recordPaidCall, text, language });
      return { answers, costUsd, durationMs };
    },
    estimateCostUsd: ({ text, language }) => costs.estimateCostUsd({ texts: [text], language }),
    decode: ({ answers }) => {
      const outcome = port.decode({ answers });
      if (outcome.status === VerificationDecodeStatus.Undecodable) return outcome;
      return { status: VerificationDecodeStatus.Decoded, decision: verificationDecisionOf(outcome.facts) };
    },
  };
}
