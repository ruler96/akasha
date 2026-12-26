import type { Environment, VerificationAnswerCaller } from '@akasha/core';
import { systemClock } from '@akasha/core';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { verifierPolicy } from '@akasha/jev-client';
import { typeSafeAnswerCallerOf } from '@akasha/jev-client/adapters';

const VERIFIER_API_KEY_VARIABLE = 'TYPESAFE_API_KEY';
export const VERIFIER_SPEND_FILE_NAME = 'spend-typesafe.json';
export const VERIFIER_BENCHMARK_FILE_NAME = 'benchmark-jev.json';
export const VERIFIER_STRATEGY_NAME = 'jev hybrid';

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
}): VerificationAnswerCaller {
  return typeSafeAnswerCallerOf({
    keyOf: () => verifierKeyOf({ environment }),
    url: VERIFIER_SYSTEM_ONE_URL,
    clock: systemClock,
    fetcher: fetch,
    recordPaidCall,
    policy: verifierPolicy,
  });
}
