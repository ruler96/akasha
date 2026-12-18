import {
  ExtractionOutcome,
  MediaKind,
  PDF_MIME,
  type ExtractedText,
  type ExtractionInput,
  type Embedder,
  type MediaTextExtractor,
  type SqlParameter,
} from '@akasha/core';
import index from '../src/index';
import { HASHING_EMBEDDER } from '../test/hashing-embedder';
import { BrainStore as ProductionBrainStore, type MediaAlarmDependencies } from '../src/brain-store';
import { createDurableDatabase } from '../src/durable-sql-database';

export * from '../src/index';

const ROWS_ROUTE = '/e2e/rows';
const MARKER_PREFIX = 'EXTRATO DE TESTE';

type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

const markerExtractor: MediaTextExtractor = {
  async extract(input: ExtractionInput): Promise<ExtractedText> {
    const isScannedDocument = input.kind === MediaKind.Document && input.mime === PDF_MIME;
    if (isScannedDocument) return { outcome: ExtractionOutcome.NoText };
    return { outcome: ExtractionOutcome.Text, text: `${MARKER_PREFIX} ${input.name}` };
  },
};

export class BrainStore extends ProductionBrainStore {
  protected mediaAlarmDependencies(): MediaAlarmDependencies | null {
    return { extractor: markerExtractor, port: this.preparationPort() };
  }

  protected sourceEmbedder(): Embedder {
    return HASHING_EMBEDDER;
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
