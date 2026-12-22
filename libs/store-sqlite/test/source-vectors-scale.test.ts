import { runInNewContext } from 'node:vm';
import { setFlagsFromString } from 'node:v8';
import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  createSourceVectorCache,
  encodeVector,
  VECTOR_LEG_TIME_BUDGET_MS,
  vectorSourceIds,
  EmbedOutcomeKind,
  type Embedder,
  type SqlDatabase,
  type SqlStatement,
  systemClock,
  boxScopeOf,
} from '@akasha/core';
import { sqlEmbeddingBackfill, sqlLexicalIndex, sqlVectorIndex } from '../src';
import { CAREER_BOX, boxIdBySlug, seedBoxes } from './search-fixtures';
import { NOW, scopeOf } from './search-fixtures';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const SYNTHETIC_MODEL = 'synthetic-scale';
const DIMENSIONS = 1024;
const DISTINCT_VECTORS = 64;
const CHUNKS_PER_SOURCE = 20;
const INSERT_BATCH_ROWS = 5_000;
const SEARCH_RUNS = 20;
const MEMORY_BUDGET_BYTES = 64 * 1024 * 1024;
const BYTES_PER_MEBIBYTE = 1024 * 1024;
const MILLISECONDS_PER_PERCENT = 100;
const MEDIAN_PERCENT = 50;
const OWNER_SIZED_CHUNKS = 18_800;
const PRODUCTION_P50_MILLISECONDS = 500;
const SCALE_SIZES = [OWNER_SIZED_CHUNKS, 50_000, 100_000];

setFlagsFromString('--expose-gc');
const garbageCollect = runInNewContext('gc') as () => void;

type Measurement = { peakBytes: number; coldMilliseconds: number; medianMilliseconds: number };

function syntheticVector({ seed }: { seed: number }): number[] {
  return Array.from({ length: DIMENSIONS }, (_, dimension) => Math.sin(seed * 31 + dimension * 0.7) + (dimension % 3) * 0.1);
}

function syntheticEmbedder(): Embedder {
  const query = syntheticVector({ seed: 1 });
  return {
    model: SYNTHETIC_MODEL,
    dimension: query.length,
    embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => query) }),
  };
}

function sourceStatement({ sourceRow, boxId }: { sourceRow: number; boxId: number }): SqlStatement {
  return {
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, title, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, ?, ?, ?, 'synthetic', '[]', ?)`,
    params: [
      `source-${sourceRow}`,
      `hash-${sourceRow}`,
      `key-${sourceRow}`,
      NOW,
      CAREER_BOX.domain,
      CAREER_BOX.sensitivity,
      `synthetic source ${sourceRow}`,
      boxId,
    ],
  };
}

function insertStatement({ chunkRow, boxId, vectors }: { chunkRow: number; boxId: number; vectors: string[] }): SqlStatement {
  return {
    sql: 'INSERT INTO source_chunks (source_id, chunk_index, domain, sensitivity, box_id, model, vector) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [
      `source-${Math.floor(chunkRow / CHUNKS_PER_SOURCE)}`,
      chunkRow % CHUNKS_PER_SOURCE,
      CAREER_BOX.domain,
      CAREER_BOX.sensitivity,
      boxId,
      SYNTHETIC_MODEL,
      vectors[chunkRow % DISTINCT_VECTORS] as string,
    ],
  };
}

async function seedChunks({ database, chunkCount }: { database: NodeSqliteDatabase; chunkCount: number }): Promise<void> {
  await seedBoxes({ database, boxes: [CAREER_BOX] });
  const boxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
  const sourceCount = Math.ceil(chunkCount / CHUNKS_PER_SOURCE);
  await database.transaction(Array.from({ length: sourceCount }, (_, sourceRow) => sourceStatement({ sourceRow, boxId })));
  const vectors = Array.from({ length: DISTINCT_VECTORS }, (_, seed) => encodeVector({ vector: syntheticVector({ seed }) }));
  const batchCount = Math.ceil(chunkCount / INSERT_BATCH_ROWS);
  await Array.from({ length: batchCount }, (_, index) => index).reduce(async (previous, index) => {
    await previous;
    const rows = Array.from({ length: Math.min(INSERT_BATCH_ROWS, chunkCount - index * INSERT_BATCH_ROWS) }, (_, offset) =>
      insertStatement({ chunkRow: index * INSERT_BATCH_ROWS + offset, boxId, vectors }),
    );
    await database.transaction(rows);
  }, Promise.resolve());
}

function measuredDatabase({ database, peakBytes }: { database: SqlDatabase; peakBytes: { value: number } }): SqlDatabase {
  const sample = (): void => {
    garbageCollect();
    const usage = process.memoryUsage();
    peakBytes.value = Math.max(peakBytes.value, usage.heapUsed + usage.arrayBuffers);
  };
  return {
    all: async <Row>(statement: SqlStatement) => {
      const rows = await database.all<Row>(statement);
      sample();
      return rows;
    },
    first: (statement) => database.first(statement),
    run: (statement) => database.run(statement),
    transaction: (statements) => database.transaction(statements),
  };
}

function medianOf({ values }: { values: number[] }): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor((sorted.length * MEDIAN_PERCENT) / MILLISECONDS_PER_PERCENT)] as number;
}

async function measureSearch({ database }: { database: NodeSqliteDatabase }): Promise<Measurement> {
  const peakBytes = { value: 0 };
  const measured = measuredDatabase({ database, peakBytes });
  const cache = createSourceVectorCache();
  garbageCollect();
  const baselineUsage = process.memoryUsage();
  const baselineBytes = baselineUsage.heapUsed + baselineUsage.arrayBuffers;
  const durations = await Array.from({ length: SEARCH_RUNS }, (_, run) => run).reduce<Promise<number[]>>(async (previous, run) => {
    const durationsSoFar = await previous;
    const started = performance.now();
    await vectorSourceIds({
      clock: systemClock,
      vectorIndex: sqlVectorIndex({ database: measured }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder: syntheticEmbedder(),
      query: `question ${run}`,
      limit: 10,
      cache,
    });
    return [...durationsSoFar, performance.now() - started];
  }, Promise.resolve([]));
  const [coldMilliseconds, ...warmDurations] = durations;
  return {
    peakBytes: peakBytes.value - baselineBytes,
    coldMilliseconds: coldMilliseconds ?? 0,
    medianMilliseconds: medianOf({ values: warmDurations }),
  };
}

describe('source vector scan at scale', () => {
  SCALE_SIZES.forEach((chunkCount) => {
    it(`keeps the scan under the memory budget with ${chunkCount} chunks`, async () => {
      const database = new NodeSqliteDatabase();
      await seedChunks({ database, chunkCount });
      const measurement = await measureSearch({ database });
      console.info(
        `chunks=${chunkCount} peak=${(measurement.peakBytes / BYTES_PER_MEBIBYTE).toFixed(1)} MiB cold=${measurement.coldMilliseconds.toFixed(1)} ms p50=${measurement.medianMilliseconds.toFixed(1)} ms`,
      );
      expect(measurement.peakBytes).toBeLessThan(MEMORY_BUDGET_BYTES);
      expect(measurement.medianMilliseconds).toBeLessThan(VECTOR_LEG_TIME_BUDGET_MS);
      if (chunkCount === OWNER_SIZED_CHUNKS) expect(measurement.medianMilliseconds).toBeLessThan(PRODUCTION_P50_MILLISECONDS);
    }, 600_000);
  });
});
