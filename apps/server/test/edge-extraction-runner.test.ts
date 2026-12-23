import { describe, expect, it } from 'vitest';
import {
  VerificationLanguage,
  constantOwnerEdgeCeilingOf,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  EDGE_CONCURRENCY,
  EDGE_DAILY_SPEND_LIMIT_USD,
  EDGE_JOB_STALE_MILLISECONDS,
  EDGE_MAX_ATTEMPTS,
  EDGE_RETRY_BASE_MILLISECONDS,
  EDGE_SPEND_PROVIDER,
  EdgeExtractionFailureReason,
  EdgeJobState,
  Domain,
  RelationKind,
  Sensitivity,
  defaultBoxSlug,
  type EdgeExtraction,
  type EdgeExtractionFailure,
  type EdgeExtractor,
  type SqlDatabase,
} from '@akasha/core';
import { sqlEdgeJobRepository, sqlSpendLedger, sqlUnitOfWork } from '@akasha/store-sqlite';
import { withBrain } from './brain';
import { createOwner } from './owners';
import { runEdgeSlice, type EdgeSource, type EdgeSourceReader, type EdgeWriter } from '../src/edge-extraction-runner';
import { contentHashOf } from '../src/source-intake';

const NOW_MILLISECONDS = Date.UTC(2026, 11, 22, 10, 0, 0);
const NOW = new Date(NOW_MILLISECONDS).toISOString();
const NEXT_UTC_MIDNIGHT = '2026-12-23T00:00:00.000Z';
const TEXT = 'Helena é sócia da Brisa Tecnologia.';
const EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'sócia da Brisa Tecnologia',
};
const COST_USD = 0.01;
const CONTENT_HASH = contentHashOf({ text: TEXT });
const SOURCE_CONTENT_HASH = 'c'.repeat(64);
const PROMPT_VERSION = 'v1';
const MODEL = 'qwen/qwen4-35b-a3b';
const SOURCE_ID = 'source-work';

const clock = { now: () => NOW_MILLISECONDS };
const random = { uuid: () => 'unused', fraction: () => 1, bytes: ({ length }: { length: number }) => new Uint8Array(length) };

async function seedSource({
  database,
  sensitivity,
  sourceId = SOURCE_ID,
}: {
  database: SqlDatabase;
  sensitivity: Sensitivity;
  sourceId?: string;
}): Promise<void> {
  await database.run({
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, 'work', ?, 0, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
    params: [
      sourceId,
      contentHashOf({ text: sourceId }),
      `r2-${sourceId}`,
      NOW,
      sensitivity,
      defaultBoxSlug({ domain: Domain.Work, sensitivity }),
    ],
  });
}

async function seedJob({
  database,
  state,
  updatedAt,
  contentSha256 = CONTENT_HASH,
}: {
  database: SqlDatabase;
  state: EdgeJobState;
  updatedAt: string;
  contentSha256?: string;
}): Promise<void> {
  await database.run({
    sql: `INSERT INTO edge_jobs (source_id, content_sha256, prompt_version, model, state, attempts, last_error, cost_usd, started_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?)`,
    params: [SOURCE_ID, contentSha256, PROMPT_VERSION, MODEL, state, updatedAt],
  });
}

function extractorReturning({
  outcomes,
}: {
  outcomes: (EdgeExtraction | EdgeExtractionFailure)[];
}): EdgeExtractor & { calls: number; inFlight: number; maxInFlight: number; languages: VerificationLanguage[] } {
  const extractor = {
    calls: 0,
    inFlight: 0,
    maxInFlight: 0,
    languages: [] as VerificationLanguage[],
    extract: async ({ language }: { language: VerificationLanguage }) => {
      extractor.calls += 1;
      extractor.languages.push(language);
      extractor.inFlight += 1;
      extractor.maxInFlight = Math.max(extractor.maxInFlight, extractor.inFlight);
      await Promise.resolve();
      await Promise.resolve();
      extractor.inFlight -= 1;
      const outcome = outcomes[Math.min(extractor.calls - 1, outcomes.length - 1)];
      if (outcome === undefined) throw new Error('no outcome');
      return outcome;
    },
  };
  return extractor;
}

function recordingWriter(): EdgeWriter & { writes: { sourceId: string; edges: unknown[] }[] } {
  const writes: { sourceId: string; edges: unknown[] }[] = [];
  return {
    writes,
    write: async ({ sourceId, edges }) => {
      writes.push({ sourceId, edges });
    },
  };
}

function readerOf({ source }: { source: EdgeSource | null }): EdgeSourceReader {
  return { readSource: async () => source };
}

function textOf({ sourceId }: { sourceId: string }): string {
  return `${TEXT} ${sourceId}`;
}

function personalSource(): EdgeSource {
  return { text: TEXT, contentHash: SOURCE_CONTENT_HASH, sensitivity: Sensitivity.Personal, injectionSuspected: false };
}

function recordingPause(): { pause: (wait: { milliseconds: number; signal: AbortSignal }) => Promise<void>; waits: number[] } {
  const waits: number[] = [];
  return {
    waits,
    pause: async ({ milliseconds }) => {
      waits.push(milliseconds);
    },
  };
}

async function runWith({
  database,
  extractor,
  source = personalSource(),
  writer = recordingWriter(),
  pauses = recordingPause(),
  language = VerificationLanguage.Portuguese,
  reader = readerOf({ source }),
}: {
  database: SqlDatabase;
  extractor: EdgeExtractor;
  source?: EdgeSource | null;
  writer?: EdgeWriter;
  pauses?: ReturnType<typeof recordingPause>;
  language?: VerificationLanguage;
  reader?: EdgeSourceReader;
}): Promise<string | null> {
  return runEdgeSlice({
    language,
    ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
    ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
    edgeJobs: sqlEdgeJobRepository({ database }),
    spendLedger: sqlSpendLedger({ database }),
    extractor,
    sources: reader,
    writer,
    clock,
    random,
    pause: pauses.pause,
  });
}

async function jobRows({
  database,
}: {
  database: SqlDatabase;
}): Promise<{ state: string; attempts: number; last_error: string | null; cost_usd: number }[]> {
  return database.all({ sql: 'SELECT state, attempts, last_error, cost_usd FROM edge_jobs ORDER BY id', params: [] });
}

async function spendToday({ database }: { database: SqlDatabase }): Promise<number> {
  const row = await database.first<{ total: number }>({
    sql: 'SELECT cost_usd AS total FROM spend_ledger WHERE provider = ? AND day = ?',
    params: [EDGE_SPEND_PROVIDER, NOW.slice(0, 10)],
  });
  if (row === null) return 0;
  return row.total;
}

describe('edge extraction runner', () => {
  it('extracts a pending job keyed by the raw intake hash of a source whose text is unchanged', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW, contentSha256: SOURCE_CONTENT_HASH });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        await runWith({
          database,
          extractor,
          source: { text: TEXT, contentHash: SOURCE_CONTENT_HASH, sensitivity: Sensitivity.Personal, injectionSuspected: false },
        });
        expect(extractor.calls).toBe(1);
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Done, attempts: 0, last_error: null, cost_usd: COST_USD }]);
      },
    });
  });

  it('finishes a job whose text was grown by media text without extracting it, the job of the grown text runs', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        const grownText = `${TEXT}\n\nTranscrição do áudio.`;
        await runWith({
          database,
          extractor,
          source: { text: grownText, contentHash: SOURCE_CONTENT_HASH, sensitivity: Sensitivity.Personal, injectionSuspected: false },
        });
        expect(extractor.calls).toBe(0);
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Done, attempts: 0, last_error: null, cost_usd: 0 }]);
      },
    });
  });

  it('extracts a pending job, writes its edges and records the spend', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        const writer = recordingWriter();
        const wake = await runWith({ database, extractor, writer });
        expect(wake).toBeNull();
        expect(writer.writes).toEqual([{ sourceId: SOURCE_ID, edges: [EDGE] }]);
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Done, attempts: 0, last_error: null, cost_usd: COST_USD }]);
        expect(await spendToday({ database })).toBeCloseTo(COST_USD);
      },
    });
  });

  it('asks the extractor for the owner language', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        await runWith({ database, extractor, language: VerificationLanguage.English });
        expect(extractor.languages).toEqual([VerificationLanguage.English]);
      },
    });
  });

  it('skips a source that is not eligible, without calling the extractor', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Intimate });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        const writer = recordingWriter();
        await runWith({
          database,
          extractor,
          source: { text: TEXT, contentHash: SOURCE_CONTENT_HASH, sensitivity: Sensitivity.Intimate, injectionSuspected: false },
          writer,
        });
        expect(extractor.calls).toBe(0);
        expect(writer.writes).toEqual([]);
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Done, attempts: 0, last_error: null, cost_usd: 0 }]);
      },
    });
  });

  it('retries a transient failure after a backoff pause and then completes', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({
          outcomes: [{ reason: EdgeExtractionFailureReason.RateLimited }, { edges: [EDGE], costUsd: COST_USD }],
        });
        const pauses = recordingPause();
        await runWith({ database, extractor, pauses });
        expect(extractor.calls).toBe(2);
        expect(pauses.waits).toHaveLength(1);
        expect(pauses.waits[0]).toBe(EDGE_RETRY_BASE_MILLISECONDS);
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Done, attempts: 1, last_error: null, cost_usd: COST_USD }]);
      },
    });
  });

  it('fails the job once its attempts are used up', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({ outcomes: [{ reason: EdgeExtractionFailureReason.Timeout }] });
        const pauses = recordingPause();
        await runWith({ database, extractor, pauses });
        expect(extractor.calls).toBe(EDGE_MAX_ATTEMPTS);
        expect(pauses.waits).toHaveLength(EDGE_MAX_ATTEMPTS - 1);
        expect(await jobRows({ database })).toEqual([
          { state: EdgeJobState.Failed, attempts: EDGE_MAX_ATTEMPTS, last_error: EdgeExtractionFailureReason.Timeout, cost_usd: 0 },
        ]);
      },
    });
  });

  it('stops the run on a rejected key without a retry and without failing the job', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        const extractor = extractorReturning({ outcomes: [{ reason: EdgeExtractionFailureReason.Unauthorized }] });
        const pauses = recordingPause();
        await runWith({ database, extractor, pauses });
        expect(extractor.calls).toBe(1);
        expect(pauses.waits).toEqual([]);
        expect(await jobRows({ database })).toEqual([
          { state: EdgeJobState.Pending, attempts: 0, last_error: EdgeExtractionFailureReason.Unauthorized, cost_usd: 0 },
        ]);
      },
    });
  });

  it('stops before calling the extractor at the daily cap and returns the next UTC midnight', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({ database, state: EdgeJobState.Pending, updatedAt: NOW });
        await database.run({
          sql: 'INSERT INTO spend_ledger (provider, day, cost_usd) VALUES (?, ?, ?)',
          params: [EDGE_SPEND_PROVIDER, NOW.slice(0, 10), EDGE_DAILY_SPEND_LIMIT_USD],
        });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        const wake = await runWith({ database, extractor });
        expect(extractor.calls).toBe(0);
        expect(wake).toBe(NEXT_UTC_MIDNIGHT);
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Pending, attempts: 0, last_error: null, cost_usd: 0 }]);
      },
    });
  });

  it('reclaims a running job left stale by a crash and completes it', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        await seedJob({
          database,
          state: EdgeJobState.Running,
          updatedAt: new Date(NOW_MILLISECONDS - EDGE_JOB_STALE_MILLISECONDS - 1).toISOString(),
        });
        const extractor = extractorReturning({ outcomes: [{ edges: [EDGE], costUsd: COST_USD }] });
        await runWith({ database, extractor });
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Done, attempts: 0, last_error: null, cost_usd: COST_USD }]);
      },
    });
  });

  it('keeps at most the concurrency of jobs in flight at once', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        const sourceIds = [1, 2, 3, 4, 5].map((index) => `source-${index}`);
        await Promise.all(sourceIds.map((sourceId) => seedSource({ database, sensitivity: Sensitivity.Personal, sourceId })));
        await Promise.all(
          sourceIds.map((sourceId) =>
            sqlUnitOfWork({ database }).commit({
              operations: [
                sqlEdgeJobRepository({ database }).enqueueOperation({
                  sourceId,
                  contentSha256: contentHashOf({ text: textOf({ sourceId }) }),
                  promptVersion: PROMPT_VERSION,
                  model: MODEL,
                  at: NOW,
                }),
              ],
            }),
          ),
        );
        const extractor = extractorReturning({ outcomes: [{ edges: [], costUsd: 0 }] });
        const reader: EdgeSourceReader = {
          readSource: async ({ sourceId }) => ({
            text: textOf({ sourceId }),
            sensitivity: Sensitivity.Personal,
            injectionSuspected: false,
            contentHash: SOURCE_CONTENT_HASH,
          }),
        };
        await runWith({ database, extractor, reader });
        expect(extractor.calls).toBe(5);
        expect(extractor.maxInFlight).toBeLessThanOrEqual(EDGE_CONCURRENCY);
      },
    });
  });

  it('enqueues one job per content, prompt version and model, however often it is asked', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, sensitivity: Sensitivity.Personal });
        const operation = sqlEdgeJobRepository({ database }).enqueueOperation({
          sourceId: SOURCE_ID,
          contentSha256: CONTENT_HASH,
          promptVersion: PROMPT_VERSION,
          model: MODEL,
          at: NOW,
        });
        await sqlUnitOfWork({ database }).commit({ operations: [operation] });
        await sqlUnitOfWork({ database }).commit({ operations: [operation] });
        expect(await jobRows({ database })).toEqual([{ state: EdgeJobState.Pending, attempts: 0, last_error: null, cost_usd: 0 }]);
      },
    });
  });
});
