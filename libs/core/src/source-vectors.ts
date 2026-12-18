import type { GrantScope } from './boxes';
import { EvidenceKind } from './graph-enums';
import { scopeClause } from './graph-queries';
import { SOURCE_EMBEDDING_CHARACTERS } from './constants';
import type { SqlDatabase, SqlStatement } from './sql-database';
import { rankBySimilarity } from './hybrid-search';

export type Embedder = { model: string; embed: (input: { texts: string[] }) => Promise<number[][]> };

type UnembeddedSource = { sourceId: string; title: string; domain: string; sensitivity: string; boxId: number };

type StoredVector = { sourceId: string; vector: string };

function vectorAt({ vectors, index }: { vectors: number[][]; index: number }): number[] {
  const vector = vectors[index];
  if (vector === undefined) throw new Error('Embedder answered fewer vectors than texts');
  return vector;
}

function unembeddedSourcesStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId
      FROM sources s WHERE NOT EXISTS (SELECT 1 FROM source_vectors sv WHERE sv.source_id = s.id) ORDER BY s.id LIMIT ?`,
    params: [limit],
  };
}

function excerptsStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: 'SELECT quote FROM evidence WHERE source_id = ? AND kind = ? ORDER BY span_start',
    params: [sourceId, EvidenceKind.Excerpt],
  };
}

function insertVectorStatement({ source, model, vector }: { source: UnembeddedSource; model: string; vector: number[] }): SqlStatement {
  return {
    sql: 'INSERT INTO source_vectors (source_id, domain, sensitivity, box_id, model, vector) VALUES (?, ?, ?, ?, ?, ?)',
    params: [source.sourceId, source.domain, source.sensitivity, source.boxId, model, JSON.stringify(vector)],
  };
}

function candidatesStatement({ scope, model }: { scope: GrantScope; model: string }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 'sv.' });
  return {
    sql: `SELECT sv.source_id AS sourceId, sv.vector AS vector FROM source_vectors sv WHERE sv.model = ?${visibility.sql}`,
    params: [model, ...visibility.params],
  };
}

async function embeddingTextOf({ database, source }: { database: SqlDatabase; source: UnembeddedSource }): Promise<string> {
  const quotes = await database.all<{ quote: string }>(excerptsStatement({ sourceId: source.sourceId }));
  return `${source.title}\n${quotes.map(({ quote }) => quote).join('\n')}`.slice(0, SOURCE_EMBEDDING_CHARACTERS);
}

export async function backfillSourceVectors({
  database,
  embedder,
  limit,
}: {
  database: SqlDatabase;
  embedder: Embedder;
  limit: number;
}): Promise<number> {
  const sources = await database.all<UnembeddedSource>(unembeddedSourcesStatement({ limit }));
  if (sources.length === 0) return 0;
  const texts = await Promise.all(sources.map((source) => embeddingTextOf({ database, source })));
  const vectors = await embedder.embed({ texts });
  await database.transaction(
    sources.map((source, index) => insertVectorStatement({ source, model: embedder.model, vector: vectorAt({ vectors, index }) })),
  );
  return sources.length;
}

export async function vectorSourceIds({
  database,
  scope,
  embedder,
  query,
  limit,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  embedder: Embedder;
  query: string;
  limit: number;
}): Promise<string[]> {
  const [queryVector] = [vectorAt({ vectors: await embedder.embed({ texts: [query] }), index: 0 })];
  const stored = await database.all<StoredVector>(candidatesStatement({ scope, model: embedder.model }));
  const candidates = stored.map(({ sourceId, vector }) => ({ id: sourceId, vector: JSON.parse(vector) as number[] }));
  return rankBySimilarity({ queryVector, candidates, limit });
}
