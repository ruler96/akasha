import { open } from 'node:fs/promises';
import { Tool, type Clock, type SearchOutcome } from '@akasha/core';
import { MEDIA_PREPARATION_PART_BYTES } from '../src/constants';
import { containerMebibytes, pause, pauseSignal, runningContainers, startSampler, workerMebibytes } from './run-environment';
import {
  DESCENDANT_SOURCES_SQL,
  type FileReport,
  type Fixture,
  MARKER_TERM,
  MEBIBYTE,
  MILLISECONDS_PER_SECOND,
  type MediaFixture,
  PART_SEARCH_LIMIT,
  SEARCH_LIMIT,
  STATUS_POLL_ATTEMPTS,
  STATUS_POLL_MILLISECONDS,
  type Toolbox,
} from './run-constants';
import { importFixture, labelOf, putMultipart, putSingle, queryRows } from './run-toolbox';

async function isSettled({ ownerId, sourceId, sha256 }: { ownerId: string; sourceId: string; sha256: string }): Promise<boolean> {
  const [row] = await queryRows({
    ownerId,
    sql: `WITH RECURSIVE family(id) AS (
        SELECT ? UNION SELECT s.id FROM sources s JOIN family f ON s.part_of_source_id = f.id
      ) SELECT (SELECT COUNT(*) FROM media_jobs WHERE source_id IN family) AS jobs,
        (SELECT COUNT(*) FROM media_jobs WHERE source_id IN family AND status = 'pending') AS pending,
        (SELECT COUNT(*) FROM media_preparations WHERE original_sha256 = ? AND status IN ('pending', 'running')) AS open`,
    params: [sourceId, sha256],
  });
  if (row === undefined) return false;
  return Number(row.jobs) > 0 && Number(row.pending) === 0 && Number(row.open) === 0;
}

export async function waitUntilSettled({
  ownerId,
  sourceId,
  sha256,
}: {
  ownerId: string;
  sourceId: string;
  sha256: string;
}): Promise<void> {
  const settled = await Array.from({ length: STATUS_POLL_ATTEMPTS }).reduce<Promise<boolean>>(async (previous) => {
    if (await previous) return true;
    const done = await isSettled({ ownerId, sourceId, sha256 });
    if (!done) await pause({ milliseconds: STATUS_POLL_MILLISECONDS, signal: pauseSignal });
    return done;
  }, Promise.resolve(false));
  if (!settled) throw new Error(`Source ${sourceId} did not settle`);
}

async function describeOutcome({ ownerId, sourceId, sha256 }: { ownerId: string; sourceId: string; sha256: string }) {
  const jobs = await queryRows({
    ownerId,
    sql: 'SELECT status, COUNT(*) AS count FROM media_jobs WHERE source_id = ? GROUP BY status',
    params: [sourceId],
  });
  const [renditions] = await queryRows({
    ownerId,
    sql: 'SELECT COUNT(*) AS count FROM media_renditions WHERE original_sha256 = ?',
    params: [sha256],
  });
  const [preparation] = await queryRows({
    ownerId,
    sql: 'SELECT status FROM media_preparations WHERE original_sha256 = ?',
    params: [sha256],
  });
  return {
    statuses: Object.fromEntries(jobs.map((job) => [String(job.status), Number(job.count)])),
    renditions: Number(renditions?.count),
    preparation: preparation === undefined ? 'none' : String(preparation.status),
  };
}

async function searchFindsAny({ toolbox, sourceIds }: { toolbox: Toolbox; sourceIds: string[] }): Promise<boolean> {
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [MARKER_TERM], limit: PART_SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some((source) => sourceIds.includes(source.sourceId));
}

async function lastPartSearchVerifiedOf({
  toolbox,
  partIds,
  term,
}: {
  toolbox: Toolbox;
  partIds: string[];
  term: string | undefined;
}): Promise<boolean | null> {
  if (term === undefined) return null;
  if (partIds.length === 0) return false;
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [term], limit: PART_SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some((source) => partIds.includes(source.sourceId));
}

async function jobReasonsOf({ ownerId, sourceId }: { ownerId: string; sourceId: string }): Promise<Record<string, string>> {
  const rows = await queryRows({
    ownerId,
    sql: 'SELECT status, last_error AS reason FROM media_jobs WHERE source_id = ?',
    params: [sourceId],
  });
  return Object.fromEntries(rows.map((row) => [String(row.status), String(row.reason)]));
}

async function renditionMimesOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): Promise<Record<string, number>> {
  const rows = await queryRows({
    ownerId,
    sql: 'SELECT m.mime AS mime, COUNT(*) AS count FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? GROUP BY m.mime',
    params: [sha256],
  });
  return Object.fromEntries(rows.map((row) => [String(row.mime), Number(row.count)]));
}

export async function renditionShasOf({ ownerId, sha256, mime }: { ownerId: string; sha256: string; mime: string }): Promise<string[]> {
  const rows = await queryRows({
    ownerId,
    sql: 'SELECT r.rendition_sha256 AS sha256 FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? AND m.mime = ?',
    params: [sha256, mime],
  });
  return rows.map((row) => String(row.sha256));
}

export async function lastPageFoundOf({
  toolbox,
  sourceId,
  sha256,
}: {
  toolbox: Toolbox;
  sourceId: string;
  sha256: string;
}): Promise<boolean> {
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [sha256], limit: SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some((source) => source.sourceId === sourceId && source.hits.some((hit) => hit.snippet.includes(sha256)));
}

export async function sourceTextOf({ toolbox, sourceId, offset }: { toolbox: Toolbox; sourceId: string; offset: number }): Promise<string> {
  const page = (await toolbox.call({ name: Tool.ReadSource, args: { sourceId, offset } })) as { text: string; nextOffset: number | null };
  if (page.nextOffset === null) return page.text;
  return `${page.text}${await sourceTextOf({ toolbox, sourceId, offset: page.nextOffset })}`;
}

export async function sourceIdOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): Promise<string> {
  const rows = await queryRows({ ownerId, sql: 'SELECT source_id AS sourceId FROM media_jobs WHERE sha256 = ? LIMIT 1', params: [sha256] });
  const [row] = rows;
  if (row === undefined) throw new Error(`no source for ${sha256}`);
  return String(row.sourceId);
}

async function searchFindsIn({ toolbox, sourceIds }: { toolbox: Toolbox; sourceIds: string[] }): Promise<boolean> {
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [MARKER_TERM], limit: SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some(
    (source) => sourceIds.includes(source.sourceId) && source.hits.some((hit) => hit.snippet.toLowerCase().includes(MARKER_TERM)),
  );
}

export async function processInlineFixture({
  fixture,
  toolbox,
  clock,
}: {
  fixture: Fixture;
  toolbox: Toolbox;
  clock: Clock;
}): Promise<FileReport> {
  const startedAt = clock.now();
  const sourceId = await importFixture({ toolbox, fixture });
  const importToDoneSeconds = (clock.now() - startedAt) / MILLISECONDS_PER_SECOND;
  return {
    file: labelOf({ fixture }),
    sourceType: fixture.sourceType,
    size: fixture.size,
    importToDoneSeconds,
    renditions: 0,
    statuses: {},
    preparation: 'none',
    searchVerified: await searchFindsIn({ toolbox, sourceIds: [sourceId] }),
    parts: 0,
    partSearchVerified: false,
    lastPartSearchVerified: null,
    renditionMimes: {},
    jobReasons: {},
    workerPeakMebibytes: 0,
    containerPeakMebibytes: 0,
  };
}

export async function processFixture({
  fixture,
  directory,
  accessToken,
  toolbox,
  rootPid,
  baselineContainers,
  clock,
}: {
  fixture: MediaFixture;
  directory: string;
  accessToken: string;
  toolbox: Toolbox;
  rootPid: number;
  baselineContainers: string[];
  clock: Clock;
}): Promise<FileReport> {
  const isMultipart = fixture.size > MEDIA_PREPARATION_PART_BYTES * 3;
  const uploadSampler = startSampler({ sample: () => workerMebibytes({ rootPid }) });
  await (isMultipart ? putMultipart : putSingle)({ fixture, directory, accessToken });
  const uploadPeak = await uploadSampler.stop();
  console.log(`${fixture.file}: uploaded, worker peak ${uploadPeak.toFixed(0)} MiB for ${(fixture.size / MEBIBYTE).toFixed(0)} MiB`);
  const preparationSampler = startSampler({ sample: () => workerMebibytes({ rootPid }) });
  const containerSampler = startSampler({
    sample: async () => {
      const started = (await runningContainers()).filter((identifier) => !baselineContainers.includes(identifier));
      return containerMebibytes({ identifiers: started });
    },
  });
  const startedAt = clock.now();
  const sourceId = await importFixture({ toolbox, fixture });
  await waitUntilSettled({ ownerId: toolbox.ownerId, sourceId, sha256: fixture.sha256 });
  const importToDoneSeconds = (clock.now() - startedAt) / MILLISECONDS_PER_SECOND;
  const workerPeakMebibytes = Math.max(uploadPeak, await preparationSampler.stop());
  const containerPeakMebibytes = await containerSampler.stop();
  const outcome = await describeOutcome({ ownerId: toolbox.ownerId, sourceId, sha256: fixture.sha256 });
  const partIds = (await queryRows({ ownerId: toolbox.ownerId, sql: DESCENDANT_SOURCES_SQL, params: [sourceId] })).map((row) =>
    String(row.id),
  );
  return {
    file: fixture.file,
    sourceType: fixture.sourceType,
    size: fixture.size,
    importToDoneSeconds,
    ...outcome,
    searchVerified: await searchFindsIn({ toolbox, sourceIds: [sourceId, ...partIds] }),
    parts: partIds.length,
    partSearchVerified: partIds.length > 0 && (await searchFindsAny({ toolbox, sourceIds: partIds })),
    lastPartSearchVerified: await lastPartSearchVerifiedOf({ toolbox, partIds, term: fixture.lastPartTerm }),
    renditionMimes: await renditionMimesOf({ ownerId: toolbox.ownerId, sha256: fixture.sha256 }),
    jobReasons: await jobReasonsOf({ ownerId: toolbox.ownerId, sourceId }),
    workerPeakMebibytes,
    containerPeakMebibytes,
  };
}
