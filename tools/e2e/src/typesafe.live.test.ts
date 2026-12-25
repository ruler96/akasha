import { buildJevBody, estimateJevCostUsd, typeSafeTransportOf } from '@akasha/jev-client';
import {
  systemClock,
  VerificationLanguage,
  VerificationVerdictStatus,
  ProviderFailureKind,
  VERIFICATION_QUESTION_TEXTS,
} from '@akasha/core';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { describe, expect, it } from 'vitest';
import { sourceVerifierOf } from '../../../apps/server/src/adapters/source-verifier-adapter';
import { systemPause } from '../../../apps/server/src/adapters/pause-adapter';
import { verifierKeyOf } from '../../../apps/server/src/verifier-key';

const LIVE_KEY = verifierKeyOf({ value: process.env.TYPESAFE_API_KEY });
const LIVE_TRANSPORT = typeSafeTransportOf({ clock: systemClock, fetcher: fetch, url: VERIFIER_SYSTEM_ONE_URL });
const LIVE_TEXT = 'Pedir o orcamento da pintura da sala ao fornecedor.';
const LIVE_TEXT_MAX_CHARACTERS = 500;
const LIVE_SPEND_CAP_USD = 0.01;
const INVALID_KEY = 'akasha-live-invalid-key';

describe.skipIf(LIVE_KEY === null)('TypeSafe contract, live', () => {
  it('decides a short text within the spend cap', async () => {
    expect(LIVE_TEXT.length).toBeLessThanOrEqual(LIVE_TEXT_MAX_CHARACTERS);
    const language = VerificationLanguage.Portuguese;
    expect(
      estimateJevCostUsd({ body: buildJevBody({ text: LIVE_TEXT, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }) }),
    ).toBeLessThanOrEqual(LIVE_SPEND_CAP_USD);
    const verdict = await sourceVerifierOf({
      key: LIVE_KEY,
      transportOf: () => LIVE_TRANSPORT,
      pause: systemPause,
      recordPaidCall: async () => undefined,
    }).verify({
      text: LIVE_TEXT,
      language,
    });
    expect(verdict.status).toBe(VerificationVerdictStatus.Decided);
  });

  it('fails an invalid key as Unauthorized', async () => {
    const verdict = await sourceVerifierOf({
      key: INVALID_KEY,
      transportOf: () => LIVE_TRANSPORT,
      pause: systemPause,
      recordPaidCall: async () => undefined,
    }).verify({
      text: LIVE_TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.Unauthorized });
  });
});
