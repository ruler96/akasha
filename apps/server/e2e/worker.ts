import {
  ExtractionOutcome,
  Sensitivity,
  MediaKind,
  PDF_MIME,
  TEXT_LAYER_MIME,
  type ExtractedText,
  type ExtractionInput,
  type Embedder,
  type MediaTextExtractor,
  type Random,
  type SqlParameter,
  type VerificationDecision,
} from '@akasha/core';
import index from '../src/index';
import { HASHING_EMBEDDER } from '../test/hashing-embedder';
import type { MediaAlarmDependencies } from '../src/brain-store';
import { BrainStore as ProductionBrainStore } from '../src/index';
import type { MediaVerifier } from '../src/media-extraction-runner';
import { createDurableDatabase } from '../src/durable-sql-database';
import { systemRandom } from '../src/random-adapter';

export * from '../src/index';

const ROWS_ROUTE = '/e2e/rows';
const MARKER_PREFIX = 'EXTRATO DE TESTE';
const CLEAN_DECISION: VerificationDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

const markerExtractor: MediaTextExtractor = {
  async extract(input: ExtractionInput): Promise<ExtractedText> {
    const isScannedDocument = input.kind === MediaKind.Document && input.mime === PDF_MIME;
    if (isScannedDocument) return { outcome: ExtractionOutcome.NoText };
    if (input.mime === TEXT_LAYER_MIME) return { outcome: ExtractionOutcome.Text, text: new TextDecoder().decode(input.bytes) };
    return { outcome: ExtractionOutcome.Text, text: `${MARKER_PREFIX} ${input.name}` };
  },
};

export class BrainStore extends ProductionBrainStore {
  protected randomPort(): Random {
    return systemRandom();
  }

  protected mediaAlarmDependencies(): MediaAlarmDependencies | null {
    return { extractor: markerExtractor, port: this.preparationPort() };
  }

  protected sourceEmbedder(): Embedder {
    return HASHING_EMBEDDER;
  }

  protected jevVerifier(): MediaVerifier {
    return async () => CLEAN_DECISION;
  }

  rows({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<Record<string, unknown>[]> {
    return createDurableDatabase({ storage: this.ctx.storage }).all<Record<string, unknown>>({ sql, params });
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
