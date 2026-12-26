import { z } from 'zod';
import {
  VerificationDecodeStatus,
  VERIFICATION_QUESTION_TEXTS,
  type Clock,
  type VerificationCallPort,
  type VerificationCostPort,
} from '@akasha/core';
import { JEV_INPUT_PRICE_PER_MILLION_USD } from './constants';
import { runJev } from './jev-client';
import { answerFactsOf, buildJevBody } from './jev';
import { faultOf } from './jev-failure';
import { estimateJevInputTokens } from './typesafe';

export function typeSafeCostPortOf(): VerificationCostPort {
  return {
    pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD,
    estimateInputTokens: ({ text, language }) =>
      estimateJevInputTokens({ body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }) }),
  };
}

export function typeSafeVerificationPortOf({
  keyOf,
  url,
  clock,
  fetcher,
}: {
  keyOf: () => string;
  url: string;
  clock: Clock;
  fetcher: typeof fetch;
}): VerificationCallPort {
  return {
    ...typeSafeCostPortOf(),
    call: async ({ text, language }) => {
      const response = await runJev({
        body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
        key: keyOf(),
        transport: { url, clock, fetcher },
      });
      return { answers: response.answers, inputTokens: response.inputTokens, durationMs: response.durationMs };
    },
    faultOf,
    decode: ({ answers }) => {
      try {
        return { status: VerificationDecodeStatus.Decoded, facts: answerFactsOf({ answers }) };
      } catch (error) {
        if (!(error instanceof z.ZodError)) throw error;
        return { status: VerificationDecodeStatus.Undecodable, detail: error.message };
      }
    },
  };
}
