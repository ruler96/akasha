import { Sensitivity, VerificationVerdictStatus, type SqlParameter, type VerificationDecision, type Verifier } from '@akasha/core';
import index, { brainDependenciesOf, preparationPortOf, sqlErrorCauseExposedOf } from '../src/index';
import { HASHING_EMBEDDER } from '../test/hashing-embedder';
import { DurableBrainStore } from '../src/adapters/durable-brain-store';
import { BrainCore } from '../src/brain-core';
import { createDurableDatabase } from '../src/adapters/durable-sql-database';
import { markerTextExtractorOf } from './adapters/marker-text-extractor';

export * from '../src/index';

const ROWS_ROUTE = '/e2e/rows';
const CLEAN_DECISION: VerificationDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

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
      exposeSqlErrorCause,
      brainOf: ({ runtime, database }) =>
        new BrainCore({
          runtime,
          database,
          dependencies: {
            ...production,
            mediaAlarm: { extractor: markerTextExtractorOf(), port: preparationPortOf({ env }) },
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
  async fetch(request: Request, env: Cloudflare.Env, context: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname !== ROWS_ROUTE) return index.fetch(request, env, context);
    const { ownerId, sql, params } = await request.json<RowsRequest>();
    const brain = env.BRAIN.get(env.BRAIN.idFromName(ownerId)) as unknown as BrainStore;
    return Response.json(await brain.rows({ sql, params }));
  },
} satisfies ExportedHandler<Cloudflare.Env>;
