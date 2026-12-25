import { Sensitivity, VerificationVerdictStatus, type SqlParameter, type VerificationDecision, type Verifier } from '@akasha/core';
import index, { brainDependenciesOf, preparationPortOf, sqlErrorCauseExposedOf } from '../src/index';
import { HASHING_EMBEDDER } from '../test/hashing-embedder';
import { BrainStore as CoreBrainStore } from '../src/brain-store';
import { createDurableDatabase } from '../src/adapters/durable-sql-database';
import { markerTextExtractorOf } from './adapters/marker-text-extractor';
import { routedResponseOf } from './rows-route';

export * from '../src/index';

const CLEAN_DECISION: VerificationDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

const cleanVerifier: Verifier = {
  verify: async () => ({ status: VerificationVerdictStatus.Decided, decision: CLEAN_DECISION }),
  estimateCostUsd: () => 0,
  costOfUsage: () => 0,
};

export class BrainStore extends CoreBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env, {
      ...brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause: sqlErrorCauseExposedOf({ env }) }),
      mediaAlarm: { extractor: markerTextExtractorOf(), port: preparationPortOf({ env }) },
      sourceEmbedder: HASHING_EMBEDDER,
      sourceVerifier: cleanVerifier,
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
  fetch: (request: Request, env: Cloudflare.Env, context: ExecutionContext) =>
    routedResponseOf({
      request,
      env,
      context,
      fallback: ({ request: fallbackRequest, env: fallbackEnv, context: fallbackContext }) =>
        index.fetch(fallbackRequest, fallbackEnv, fallbackContext),
      brainOf: ({ env: brainEnv, ownerId }) => brainEnv.BRAIN.get(brainEnv.BRAIN.idFromName(ownerId)) as unknown as BrainStore,
    }),
} satisfies ExportedHandler<Cloudflare.Env>;
