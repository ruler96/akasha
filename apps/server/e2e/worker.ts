import { Sensitivity, preparationInstanceNameOf, VerificationVerdictStatus, type VerificationDecision, type Verifier } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import index, { brainDependenciesOf, htmlTextPortOf, sqlErrorCauseExposedOf } from '../src/index';
import { HASHING_EMBEDDER } from '../test/hashing-embedder';
import { preparationRequesterOf } from '../src/adapters/object-stubs-adapter';
import { mediaPreparationPortOf } from '../src/media-preparation-requests';
import { DurableBrainStore } from '../src/adapters/durable-brain-store';
import { BrainCore } from '../src/brain-core';
import { createDurableDatabase } from '../src/adapters/durable-sql-database';
import { markerTextExtractorOf } from './adapters/marker-text-extractor';
import { routedResponseOf } from './rows-route';
import type { SqlParameter } from '@akasha/store-sqlite';
import type { E2eEnv } from './types/worker.types';

export * from '../src/index';

const CLEAN_DECISION: VerificationDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

const cleanVerifier: Verifier = {
  verify: async () => ({ status: VerificationVerdictStatus.Decided, decision: CLEAN_DECISION }),
  estimateCostUsd: () => 0,
  costOfUsage: () => 0,
};

export class BrainStore extends DurableBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    const exposeSqlErrorCause = sqlErrorCauseExposedOf({ env });
    const production = brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause });
    super(state, env, {
      clock: systemClock,
      brainOf: ({ runtime }) =>
        new BrainCore({
          runtime,
          dependencies: {
            ...production,
            mediaAlarm: {
              extractor: markerTextExtractorOf(),
              htmlText: htmlTextPortOf(),
              port: mediaPreparationPortOf({
                isBound: env.MEDIA_PREPARER !== undefined,
                requesterOf: () => preparationRequesterOf({ namespace: env.MEDIA_PREPARER, instanceNameOf: preparationInstanceNameOf }),
              }),
            },
            sourceEmbedder: HASHING_EMBEDDER,
            sourceVerifier: cleanVerifier,
          },
        }),
    });
  }

  rows({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<Record<string, unknown>[]> {
    return createDurableDatabase({
      storage: this.ctx.storage,
      exposeCause: sqlErrorCauseExposedOf({ env: this.env }),
    }).all<Record<string, unknown>>({ sql, params });
  }
}

export default {
  fetch(request: Request, env: E2eEnv, context: ExecutionContext): Promise<Response> {
    return routedResponseOf({
      request,
      env,
      context,
      fallback: ({ request, env, context }) => index.fetch(request, env, context),
      brainOf: ({ env, ownerId }) => env.BRAIN.get(env.BRAIN.idFromName(ownerId)),
    });
  },
} satisfies ExportedHandler<E2eEnv>;
