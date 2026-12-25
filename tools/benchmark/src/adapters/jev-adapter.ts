import { systemClock } from '@akasha/core';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { buildJevBody, decideByJev, runJev, typeSafeTransportOf, verificationRequestCostUsd } from '@akasha/jev-client';
import type { Budget } from '../budget';
import type { JevPort } from '../jev-benchmark';
import { jevSpendRecorderOf } from '../jev-spend-recorder';

export function jevAdapterOf({ budget }: { budget: Budget }): JevPort {
  return {
    callJev: ({ text, language, key }) =>
      runJev({
        body: buildJevBody({ text, language }),
        key,
        transport: typeSafeTransportOf({ clock: systemClock, url: VERIFIER_SYSTEM_ONE_URL, fetcher: fetch }),
        recordPaidCall: jevSpendRecorderOf({ budget }),
      }),
    estimateUsd: ({ text, language }) => verificationRequestCostUsd({ texts: [text], language }),
    decide: decideByJev,
  };
}
