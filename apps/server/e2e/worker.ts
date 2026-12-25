import {
  ExtractionOutcome,
  Sensitivity,
  MediaKind,
  PDF_MIME,
  TEXT_LAYER_MIME,
  VerificationVerdictStatus,
  type ExtractedText,
  type ExtractionInput,
  type MediaTextExtractor,
  type SqlParameter,
  type VerificationDecision,
  type Verifier,
} from '@akasha/core';
import index, { brainDependenciesOf, preparationPortOf, sqlErrorCauseExposedOf } from '../src/index';
import { HASHING_EMBEDDER } from '../test/hashing-embedder';
import { DurableBrainStore } from '../src/adapters/durable-brain-store';
import { BrainCore } from '../src/brain-core';
import { createDurableDatabase } from '../src/adapters/durable-sql-database';

export * from '../src/index';

const ROWS_ROUTE = '/e2e/rows';
const MARKER_PREFIX = 'EXTRATO DE TESTE';
const CLEAN_DECISION: VerificationDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

const cleanVerifier: Verifier = {
  verify: async () => ({ status: VerificationVerdictStatus.Decided, decision: CLEAN_DECISION }),
  estimateCostUsd: () => 0,
};

const markerExtractor: MediaTextExtractor = {
  async extract(input: ExtractionInput): Promise<ExtractedText> {
    const isScannedDocument = input.kind === MediaKind.Document && input.mime === PDF_MIME;
    if (isScannedDocument) return { outcome: ExtractionOutcome.NoText };
    if (input.mime === TEXT_LAYER_MIME) return { outcome: ExtractionOutcome.Text, text: new TextDecoder().decode(input.bytes) };
    return { outcome: ExtractionOutcome.Text, text: `${MARKER_PREFIX} ${input.name}` };
  },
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
            mediaAlarm: { extractor: markerExtractor, port: preparationPortOf({ env }) },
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
