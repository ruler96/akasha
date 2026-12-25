import type { Environment } from '@akasha/core';
import { systemClock, VERIFICATION_QUESTION_TEXTS } from '@akasha/core';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { buildJevBody, decideByJev, runJev, typeSafeTransportOf, verificationRequestCostUsd } from '@akasha/jev-client';
import type { VerifierPort } from '../verifier-benchmark';
import { VERIFIER_API_KEY_VARIABLE } from './constants';

function verifierKeyOf({ environment }: { environment: Environment }): string {
  const key = environment.valueOf({ name: VERIFIER_API_KEY_VARIABLE });
  if (key === null) throw new Error(`${VERIFIER_API_KEY_VARIABLE} missing from the root .env`);
  if (key.length === 0) throw new Error(`${VERIFIER_API_KEY_VARIABLE} empty in the root .env`);
  return key;
}

export function verifierAdapterOf({
  recordPaidCall,
  environment,
}: {
  recordPaidCall: ({ costUsd }: { costUsd: number }) => Promise<void>;
  environment: Environment;
}): VerifierPort {
  return {
    callVerifier: ({ text, language }) =>
      runJev({
        body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
        key: verifierKeyOf({ environment }),
        transport: typeSafeTransportOf({ clock: systemClock, url: VERIFIER_SYSTEM_ONE_URL, fetcher: fetch }),
        recordPaidCall,
      }),
    estimateUsd: ({ text, language }) =>
      verificationRequestCostUsd({ texts: [text], questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
    decide: decideByJev,
  };
}
