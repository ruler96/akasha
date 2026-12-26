import { systemClock, verificationAnswerCallerOf, type Environment, type VerificationAnswerCaller } from '@akasha/core';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { typeSafeVerificationPortOf } from '@akasha/jev-client/adapters';
import { VERIFIER_API_KEY_VARIABLE } from '../constants';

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
  return verificationAnswerCallerOf({
    port: typeSafeVerificationPortOf({
      keyOf: () => verifierKeyOf({ environment }),
      url: VERIFIER_SYSTEM_ONE_URL,
      clock: systemClock,
      fetcher: fetch,
    }),
    recordPaidCall,
  });
}
