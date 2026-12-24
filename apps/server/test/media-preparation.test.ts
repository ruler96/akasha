import {
  constantOwnerEdgeCeilingOf,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  AgentRole,
  Domain,
  ExtractionOutcome,
  linkMediaStatements,
  MEDIA_DOCUMENT_MAX_BYTES,
  MEDIA_JOB_MAX_ATTEMPTS,
  MEDIA_PDF_TEXT_CEILING_BYTES,
  MediaJobStatus,
  MediaKind,
  MediaPreparationStatus,
  MediaRenderer,
  MediaType,
  Sensitivity,
  systemClock,
  Tool,
  type ExtractedText,
  textPartTitleOf,
  type LinkableMedia,
  type MediaTextExtractor,
  type WriteOperation,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { env, runInDurableObject } from 'cloudflare:test';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  sqlCrossBoxCountRepository,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlMediaJobRepository,
  sqlMediaPreparationRepository,
  sqlNotImportedRepository,
  sqlUnitOfWork,
} from '@akasha/store-sqlite';
import { queryBrain, withBrain } from './brain';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { createOwner, primaryOwner, type TestOwner, TEST_OWNER_LANGUAGE } from './owners';
import { preparationStubOf } from '../src/adapters/durable-object-stubs';
import { preparationInstanceNameOf } from '../src/brain-routing';
import type { RoleContext } from '../src/context';
import {
  MEDIA_ORIGINAL_NOT_UPLOADED_REASON,
  MEDIA_OWNER_ID_KEY,
  MEDIA_PREPARATION_EMPTY_REASON,
  MEDIA_PREPARATION_AWAITING_SLOT_REASON,
  MEDIA_PREPARATION_CONCURRENCY_PER_OWNER,
  MEDIA_PREPARATION_PART_BYTES,
  MEDIA_PREPARATION_UNAVAILABLE_REASON,
  MEDIA_ORIGINAL_NEEDS_NO_PREPARATION_REASON,
  MEDIA_RENDITION_OF_ORIGINAL_REASON,
  MEDIA_RENDITION_TYPE_REASON,
  MEDIA_PREPARATION_RUNNING_REASON,
} from '../src/constants';
import { PreparationInstanceStatus } from '../src/enums';
import { htmlTextOf } from '../src/html-text';
import { containerPreparationPort } from '../src/adapters/media-preparation-adapter';
import {
  TransientPreparationError,
  type MediaPreparationPort,
  type PreparationInstance,
  type PreparationStatus,
} from '../src/media-preparation-port';
import { mediaKeyOf } from '../src/media-key';
import { registerOwnerMediaTools } from '../src/owner-media-tools';
import { workersAiExtractor } from '../src/index';
import { instantOf } from '../src/time';
import { runPreparation } from '../src/media-preparation-runner';
import { systemPause } from '../src/adapters/pause-adapter';
import { testRandom } from './system-random';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const ONE_MEGABYTE = 1024 * 1024;
const LARGE_VIDEO_BYTES = MEDIA_PREPARATION_PART_BYTES + ONE_MEGABYTE;
const SIXTEEN_MEGABYTES = 16 * ONE_MEGABYTE;
const SCAN_FAILURE = 'ffmpeg exited with code 1';
const TEXT_LAYER_NAME = 'text.txt';
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const FRAME = { name: 'frame-0.jpg', mime: 'image/jpeg', bytes: new TextEncoder().encode('frame zero') };
const SPEECH = { name: 'speech-0.mp3', mime: 'audio/mpeg', bytes: new TextEncoder().encode('speech zero') };

function pageOf({ name, text }: { name: string; text: string }): Rendition & { text: string } {
  return { name, mime: 'image/png', text, bytes: new TextEncoder().encode(text) };
}

const PAGE_ONE = pageOf({ name: 'page-1.png', text: 'Pagina um. Cabecalho do relatorio e girassol' });
const PAGE_TWO = pageOf({ name: 'page-2.png', text: 'Pagina dois. Tabela de custos e xilofone' });
const PAGE_THREE = pageOf({ name: 'page-3.png', text: 'Pagina tres. Marcador final astrolabio' });

type Row = Record<string, unknown>;

type Rendition = { name: string; mime: string; bytes: Uint8Array };

type FakeContainer = {
  port: MediaPreparationPort;
  uploads: { offset: number; length: number }[];
  starts: { mime: string; size: number; extractText: boolean; fromPage: number }[];
  downloads: string[];
  maxConcurrentDownloads: number;
  cleanups: number;
  instances: PreparationInstance[];
  restart: () => void;
  script: PreparationStatus[];
  uploadFailures: Error[];
  unstartedAnswer: PreparationStatus | null;
};

function shaOf({ bytes }: { bytes: Uint8Array }): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function doneStatus({
  renditions,
  note = null,
  pageBatch = null,
}: {
  renditions: Rendition[];
  note?: string | null;
  pageBatch?: { nextPage: number | null; pageTotal: number } | null;
}): PreparationStatus {
  return {
    status: PreparationInstanceStatus.Done,
    reason: null,
    note,
    pageBatch,
    renditions: renditions.map(({ name, mime, bytes }) => ({ name, mime, size: bytes.byteLength })),
  };
}

function runningStatus(): PreparationStatus {
  return { status: PreparationInstanceStatus.Running, reason: null, note: null, pageBatch: null, renditions: [] };
}

function failedStatus({ reason }: { reason: string }): PreparationStatus {
  return { status: PreparationInstanceStatus.Failed, reason, note: null, pageBatch: null, renditions: [] };
}

function fakeContainer({ renditions, script }: { renditions: Rendition[]; script: PreparationStatus[] }): FakeContainer {
  const state = { received: 0, isStarted: false, inFlightDownloads: 0 };
  const container: FakeContainer = {
    uploads: [],
    starts: [],
    downloads: [],
    maxConcurrentDownloads: 0,
    cleanups: 0,
    instances: [],
    script,
    uploadFailures: [],
    unstartedAnswer: null,
    restart: () => {
      state.received = 0;
      state.isStarted = false;
    },
    port: {
      async upload({ instance, offset, bytes }) {
        container.instances.push(instance);
        const failure = container.uploadFailures.shift();
        if (failure !== undefined) throw failure;
        container.uploads.push({ offset, length: bytes.byteLength });
        if (offset !== state.received) return { receivedBytes: state.received };
        state.received += bytes.byteLength;
        return { receivedBytes: state.received };
      },
      async start({ instance, mime, size, extractText, fromPage }) {
        container.instances.push(instance);
        if (size !== state.received) throw new Error('start before the whole input arrived');
        state.isStarted = true;
        container.starts.push({ mime, size, extractText, fromPage });
      },
      async status({ instance }) {
        container.instances.push(instance);
        if (!state.isStarted) return container.unstartedAnswer;
        const next = container.script.shift();
        if (next === undefined) throw new Error('no scripted status left');
        return next;
      },
      async download({ instance, name }) {
        container.instances.push(instance);
        container.downloads.push(name);
        state.inFlightDownloads += 1;
        container.maxConcurrentDownloads = Math.max(container.maxConcurrentDownloads, state.inFlightDownloads);
        await new Promise((resolve) => setTimeout(resolve, 0));
        state.inFlightDownloads -= 1;
        const rendition = renditions.find((candidate) => candidate.name === name);
        if (rendition === undefined) throw new Error('unknown rendition');
        return rendition.bytes.slice().buffer;
      },
      async tile() {
        throw new Error('tiling is not scripted for this container');
      },
      async cleanup({ instance }) {
        container.instances.push(instance);
        container.cleanups += 1;
      },
    },
  };
  return container;
}

function containersOfEachOriginal({ renditions }: { renditions: Rendition[] }) {
  const started = new Set<string>();
  const finished = new Set<string>();
  const port: MediaPreparationPort = {
    async upload({ offset, bytes }) {
      return { receivedBytes: offset + bytes.byteLength };
    },
    async start({ instance }) {
      started.add(instance.sha256);
    },
    async status({ instance }) {
      if (!started.has(instance.sha256)) return null;
      return finished.has(instance.sha256) ? doneStatus({ renditions }) : runningStatus();
    },
    async download() {
      return FRAME.bytes.slice().buffer;
    },
    async tile() {
      throw new Error('tiling is not scripted for this container');
    },
    async cleanup() {},
  };
  return { port, started, finish: (sha256: string) => finished.add(sha256) };
}

function brainOf({ owner }: { owner: TestOwner }) {
  return env.BRAIN.get(env.BRAIN.idFromName(owner.ownerId));
}

function textExtractor(): MediaTextExtractor {
  return { extract: async (): Promise<ExtractedText> => ({ outcome: ExtractionOutcome.Text, text: 'texto extraido' }) };
}

function noTextExtractor(): MediaTextExtractor {
  return { extract: async (): Promise<ExtractedText> => ({ outcome: ExtractionOutcome.NoText }) };
}

function pageTextExtractor(): MediaTextExtractor {
  return {
    extract: async ({ bytes, mime }): Promise<ExtractedText> => {
      if (mime === 'application/pdf') return { outcome: ExtractionOutcome.NoText };
      return { outcome: ExtractionOutcome.Text, text: new TextDecoder('utf-8').decode(bytes) };
    },
  };
}

async function sourceTextOf({ owner, sourceId }: { owner: TestOwner; sourceId: string }): Promise<string> {
  const [row] = await queryBrain({ owner, sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?', params: [sourceId] });
  if (row === undefined) throw new Error('no source text for the source');
  return String(row.text);
}

function runSlice({
  owner,
  port,
  extractor = textExtractor(),
}: {
  owner: TestOwner;
  port: MediaPreparationPort | null;
  extractor?: MediaTextExtractor;
}): Promise<string | null> {
  return runInDurableObject(brainOf({ owner }), (instance) =>
    instance.runMediaExtractionSlice({ random: testRandom, clock: systemClock, extractor, verify: async () => null, port }),
  );
}

async function makeDueNow({ owner }: { owner: TestOwner }): Promise<void> {
  await withBrain({
    owner,
    work: (database) =>
      database.run({
        sql: 'UPDATE media_jobs SET next_attempt_at = ? WHERE status = ?',
        params: [instantOf({ clock: systemClock }), MediaJobStatus.Pending],
      }),
  });
}

async function setupOwner(): Promise<{ owner: TestOwner; token: string }> {
  const owner = primaryOwner();
  const { access_token: token } = await obtainToken({ owner, role: AgentRole.Owner });
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: CAREER }))).toBeNull();
  return { owner, token };
}

async function storeMedia({ owner, mime, bytes }: { owner: TestOwner; mime: string; bytes: Uint8Array }): Promise<string> {
  const sha256 = shaOf({ bytes });
  await env.MEDIA.put(mediaKeyOf({ ownerId: owner.ownerId, sha256 }), bytes, { httpMetadata: { contentType: mime } });
  await brainOf({ owner }).registerMedia({ sha256, mime, size: bytes.byteLength });
  return sha256;
}

async function importSource({
  token,
  externalReference,
  boxSlug = CAREER.slug,
}: {
  token: string;
  externalReference: string;
  boxSlug?: string;
}): Promise<string> {
  const response = await callTool({
    token,
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference,
          originalDate: '2026-03-04',
          box: boxSlug,
          sourceType: MediaType.Note,
          title: `Note ${externalReference}`,
          text: `Nota com anexo ${externalReference}`,
          model: 'preparation-test',
          media: [],
        },
      ],
    },
  });
  expect(toolError(response)).toBeNull();
  const [result] = (toolContent(response) as { results: { sourceId: string | null }[] }).results;
  if (result === undefined || result.sourceId === null) throw new Error('import did not create a source');
  return result.sourceId;
}

async function importLinked({
  owner,
  token,
  externalReference,
  media,
  boxSlug = CAREER.slug,
}: {
  owner: TestOwner;
  token: string;
  externalReference: string;
  media: string[];
  boxSlug?: string;
}): Promise<string> {
  const sourceId = await importSource({ token, externalReference, boxSlug });
  const at = instantOf({ clock: systemClock });
  await withBrain({
    owner,
    work: async (database, storage, { mediaJobRepository }) => {
      const registered = await mediaJobRepository.registeredMedia({ sha256s: media });
      await database.transaction(linkMediaStatements({ sourceId, media: registered, at }));
      await storage.put(MEDIA_OWNER_ID_KEY, owner.ownerId);
    },
  });
  return sourceId;
}

async function jobsOf({ owner, sourceId }: { owner: TestOwner; sourceId: string }): Promise<Row[]> {
  return queryBrain({
    owner,
    sql: 'SELECT sha256, status, attempts, last_error AS lastError FROM media_jobs WHERE source_id = ? ORDER BY sha256',
    params: [sourceId],
  });
}

async function jobOf({ owner, sourceId, sha256 }: { owner: TestOwner; sourceId: string; sha256: string }): Promise<Row> {
  const job = (await jobsOf({ owner, sourceId })).find((candidate) => candidate.sha256 === sha256);
  if (job === undefined) throw new Error('no media job for the media');
  return job;
}

async function preparationOf({ owner, sha256 }: { owner: TestOwner; sha256: string }): Promise<Row | undefined> {
  const [row] = await queryBrain({
    owner,
    sql: 'SELECT status, attempts, uploaded_bytes AS uploadedBytes, rendered_by AS renderedBy, last_error AS lastError FROM media_preparations WHERE original_sha256 = ?',
    params: [sha256],
  });
  return row;
}

async function childrenOf({ owner, sourceId }: { owner: TestOwner; sourceId: string }): Promise<Row[]> {
  return queryBrain({
    owner,
    sql: 'SELECT id, title, box_id AS boxId, part_index AS partIndex FROM sources WHERE part_of_source_id = ? ORDER BY part_index',
    params: [sourceId],
  });
}

function textPartOf({ name, text }: { name: string; text: string }): Rendition {
  return { name, mime: 'text/plain', bytes: new TextEncoder().encode(text) };
}

async function renditionsOf({ owner, sha256 }: { owner: TestOwner; sha256: string }): Promise<string[]> {
  const rows = await queryBrain({
    owner,
    sql: 'SELECT rendition_sha256 AS sha256 FROM media_renditions WHERE original_sha256 = ? ORDER BY rendition_sha256',
    params: [sha256],
  });
  return rows.map((row) => String(row.sha256));
}

function attach({ token, attachment }: { token: string; attachment: Record<string, unknown> }) {
  return callTool({ token, name: Tool.AttachMedia, args: { attachments: [attachment] } });
}

describe('server media preparation', () => {
  it('shows a job whose original is being prepared in the container as waiting for that, not as queued', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new Uint8Array(LARGE_VIDEO_BYTES) });
    const sourceId = await importLinked({ owner, token, externalReference: 'clip-running', media: [video] });
    const container = fakeContainer({ renditions: [FRAME], script: [runningStatus()] });
    await runSlice({ owner, port: container.port });
    const page = toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: { offset: 0 } })) as {
      pending: { sourceId: string; reason: string }[];
    };
    expect(page.pending).toEqual([expect.objectContaining({ sourceId, reason: MEDIA_PREPARATION_RUNNING_REASON })]);
  });

  it('uploads the original in ordered parts, registers each rendition once, marks the original rendered and extracts the renditions', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new Uint8Array(LARGE_VIDEO_BYTES) });
    const sourceId = await importLinked({ owner, token, externalReference: 'clip', media: [video] });
    const container = fakeContainer({
      renditions: [FRAME, SPEECH],
      script: [runningStatus(), doneStatus({ renditions: [FRAME, SPEECH] })],
    });
    await runSlice({ owner, port: container.port });
    expect(container.uploads).toEqual([
      { offset: 0, length: MEDIA_PREPARATION_PART_BYTES },
      { offset: MEDIA_PREPARATION_PART_BYTES, length: ONE_MEGABYTE },
    ]);
    expect(container.starts).toEqual([{ mime: 'video/mp4', size: LARGE_VIDEO_BYTES, extractText: false, fromPage: 1 }]);
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({ status: MediaPreparationStatus.Running });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    const frame = shaOf({ bytes: FRAME.bytes });
    const speech = shaOf({ bytes: SPEECH.bytes });
    expect(container.downloads).toEqual([FRAME.name, SPEECH.name]);
    expect(container.cleanups).toBe(1);
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({
      status: MediaPreparationStatus.Done,
      renderedBy: MediaRenderer.Server,
    });
    expect(await renditionsOf({ owner, sha256: video })).toEqual([frame, speech].sort());
    expect((await env.MEDIA.get(mediaKeyOf({ ownerId: owner.ownerId, sha256: frame })))?.size).toBe(FRAME.bytes.byteLength);
    expect(await jobsOf({ owner, sourceId })).toEqual(
      [
        { sha256: video, status: MediaJobStatus.Rendered },
        { sha256: frame, status: MediaJobStatus.Done },
        { sha256: speech, status: MediaJobStatus.Done },
      ]
        .sort((first, second) => first.sha256.localeCompare(second.sha256))
        .map((job) => expect.objectContaining(job)),
    );
    expect(container.starts).toHaveLength(1);
  });

  it('prepares an original linked by two sources once and renders both', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('short clip') });
    const first = await importLinked({ owner, token, externalReference: 'first', media: [video] });
    const second = await importLinked({ owner, token, externalReference: 'second', media: [video] });
    const container = fakeContainer({ renditions: [FRAME], script: [doneStatus({ renditions: [FRAME] })] });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    const frame = shaOf({ bytes: FRAME.bytes });
    expect(container.starts).toHaveLength(1);
    expect(await renditionsOf({ owner, sha256: video })).toEqual([frame]);
    expect(await jobOf({ owner, sourceId: first, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await jobOf({ owner, sourceId: second, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await jobOf({ owner, sourceId: second, sha256: frame })).toMatchObject({ status: MediaJobStatus.Done });
  });

  it('links each entry of a zip as media of its own, with a job for its source, and leaves the zip without renditions', async () => {
    const { owner, token } = await setupOwner();
    const archive = await storeMedia({ owner, mime: 'application/zip', bytes: new TextEncoder().encode('whatsapp export') });
    const sourceId = await importLinked({ owner, token, externalReference: 'zip-entries', media: [archive] });
    const voice = { name: 'PTT-0001.opus', mime: 'audio/opus', bytes: new TextEncoder().encode('voice note') };
    const chat = { name: 'conversa.txt', mime: 'text/plain', bytes: new TextEncoder().encode('01/12/2026, 10:00 - Maria: Oi') };
    const container = fakeContainer({
      renditions: [voice, chat],
      script: [doneStatus({ renditions: [voice, chat], note: 'archive entries not indexed: notes.xyz (unsupported_type)' })],
    });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    expect(await renditionsOf({ owner, sha256: archive })).toEqual([]);
    expect(await jobOf({ owner, sourceId, sha256: archive })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await jobOf({ owner, sourceId, sha256: shaOf({ bytes: voice.bytes }) })).toBeDefined();
    expect(await jobOf({ owner, sourceId, sha256: shaOf({ bytes: chat.bytes }) })).toBeDefined();
  });

  it.each([
    ['answers not found', null],
    ['answers idle', { status: PreparationInstanceStatus.Idle, reason: null, note: null, pageBatch: null, renditions: [] }],
  ])('uploads again when the container restarted and %s', async (_name, lost) => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('short clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'restart', media: [video] });
    const container = fakeContainer({ renditions: [FRAME], script: [runningStatus(), doneStatus({ renditions: [FRAME] })] });
    await runSlice({ owner, port: container.port });
    container.restart();
    container.unstartedAnswer = lost;
    await Array.from({ length: 3 }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await makeDueNow({ owner });
      await runSlice({ owner, port: container.port });
    }, Promise.resolve());
    expect(container.uploads).toHaveLength(2);
    expect(container.starts).toHaveLength(2);
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
  });

  it('marks the original failed with the reason of the container when preparation fails for good', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('broken clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'broken', media: [video] });
    const container = fakeContainer({ renditions: [], script: [failedStatus({ reason: SCAN_FAILURE })] });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({ status: MediaJobStatus.Failed, lastError: SCAN_FAILURE });
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({ status: MediaPreparationStatus.Failed, lastError: SCAN_FAILURE });
    const status = toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: { offset: 0 } })) as { items: Row[] };
    expect(status.items).toEqual([expect.objectContaining({ sourceId, sha256: video, reason: SCAN_FAILURE })]);
  });

  it('runs a failed preparation again when the owner retries the failed jobs, and renders it', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('retried clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'retried', media: [video] });
    const failing = fakeContainer({ renditions: [], script: [failedStatus({ reason: SCAN_FAILURE })] });
    await runSlice({ owner, port: failing.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: failing.port });
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({ status: MediaPreparationStatus.Failed });
    expect(failing.cleanups).toBeGreaterThan(0);
    expect(toolContent(await callTool({ token, name: Tool.ExtractionRetryFailed, args: {} }))).toEqual({ retried: 1 });
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({
      status: MediaPreparationStatus.Pending,
      attempts: 0,
      lastError: null,
    });
    const working = fakeContainer({ renditions: [FRAME], script: [runningStatus(), doneStatus({ renditions: [FRAME] })] });
    await Array.from({ length: 3 }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await makeDueNow({ owner });
      await runSlice({ owner, port: working.port });
    }, Promise.resolve());
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
  });

  it('fails an original whose preparation produced nothing', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('empty clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'empty', media: [video] });
    const container = fakeContainer({ renditions: [], script: [doneStatus({ renditions: [] })] });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({
      status: MediaJobStatus.Failed,
      lastError: MEDIA_PREPARATION_EMPTY_REASON,
    });
  });

  it('retries a transient container error with backoff and gives up after the bounded attempts', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('flaky clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'flaky', media: [video] });
    const container = fakeContainer({ renditions: [], script: [] });
    container.uploadFailures.push(
      ...Array.from({ length: MEDIA_JOB_MAX_ATTEMPTS }, () => new TransientPreparationError('container starting')),
    );
    await runSlice({ owner, port: container.port });
    const waiting = await jobOf({ owner, sourceId, sha256: video });
    expect(waiting).toMatchObject({ status: MediaJobStatus.Pending, lastError: 'container starting' });
    const [due] = await queryBrain({
      owner,
      sql: 'SELECT next_attempt_at AS nextAttemptAt FROM media_jobs WHERE source_id = ?',
      params: [sourceId],
    });
    expect(Date.parse(String(due?.nextAttemptAt))).toBeGreaterThan(Date.now());
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({ status: MediaPreparationStatus.Pending, attempts: 1 });
    await Array.from({ length: MEDIA_JOB_MAX_ATTEMPTS - 1 }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await makeDueNow({ owner });
      await runSlice({ owner, port: container.port });
    }, Promise.resolve());
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({
      status: MediaJobStatus.Failed,
      attempts: MEDIA_JOB_MAX_ATTEMPTS,
      lastError: 'container starting',
    });
  });

  it('recovers from one transient error without losing the preparation', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('second chance clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'recover', media: [video] });
    const container = fakeContainer({ renditions: [FRAME], script: [doneStatus({ renditions: [FRAME] })] });
    container.uploadFailures.push(new TransientPreparationError('container starting'));
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
  });

  it('keeps at most the concurrency limit of preparations running for one owner and starts the next when a slot frees', async () => {
    const { owner, token } = await setupOwner();
    const originals = await Promise.all(
      Array.from({ length: MEDIA_PREPARATION_CONCURRENCY_PER_OWNER + 1 }, (_, index) =>
        storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode(`concurrent clip ${index}`) }),
      ),
    );
    await importLinked({ owner, token, externalReference: 'concurrent', media: originals });
    const containers = containersOfEachOriginal({ renditions: [FRAME] });
    await runSlice({ owner, port: containers.port });
    expect(containers.started.size).toBe(MEDIA_PREPARATION_CONCURRENCY_PER_OWNER);
    const waiting = originals.find((sha256) => !containers.started.has(sha256));
    const [first] = [...containers.started];
    if (waiting === undefined || first === undefined) throw new Error('expected one waiting and one running original');
    containers.finish(first);
    await makeDueNow({ owner });
    await runSlice({ owner, port: containers.port });
    expect(containers.started.has(waiting)).toBe(true);
    expect(containers.started.size).toBe(MEDIA_PREPARATION_CONCURRENCY_PER_OWNER + 1);
  });

  it('shows a waiting original with the reason it waits for a preparation slot', async () => {
    const { owner, token } = await setupOwner();
    const originals = await Promise.all(
      Array.from({ length: MEDIA_PREPARATION_CONCURRENCY_PER_OWNER + 1 }, (_, index) =>
        storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode(`slot reason clip ${index}`) }),
      ),
    );
    const sourceId = await importLinked({ owner, token, externalReference: 'slot-reason', media: originals });
    const containers = containersOfEachOriginal({ renditions: [FRAME] });
    await runSlice({ owner, port: containers.port });
    const waiting = originals.find((sha256) => !containers.started.has(sha256));
    if (waiting === undefined) throw new Error('expected one waiting original');
    expect(await jobOf({ owner, sourceId, sha256: waiting })).toMatchObject({
      status: MediaJobStatus.Pending,
      lastError: MEDIA_PREPARATION_AWAITING_SLOT_REASON,
    });
  });

  it('lets a waiting original start when the source of a running one is forgotten, so its slot is not held', async () => {
    const { owner, token } = await setupOwner();
    const originals = await Promise.all(
      Array.from({ length: MEDIA_PREPARATION_CONCURRENCY_PER_OWNER + 1 }, (_, index) =>
        storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode(`forgotten clip ${index}`) }),
      ),
    );
    await importLinked({ owner, token, externalReference: 'forgotten', media: originals });
    const containers = containersOfEachOriginal({ renditions: [FRAME] });
    await runSlice({ owner, port: containers.port });
    const waiting = originals.find((sha256) => !containers.started.has(sha256));
    const [running] = [...containers.started];
    if (waiting === undefined || running === undefined) throw new Error('expected one waiting and one running original');
    await withBrain({
      owner,
      work: (database) => database.run({ sql: 'DELETE FROM media_jobs WHERE sha256 = ?', params: [running] }),
    });
    await makeDueNow({ owner });
    await runSlice({ owner, port: containers.port });
    expect(containers.started.has(waiting)).toBe(true);
  });

  it('moves a job in flight to the replacement container when the binding is cut over, and finishes it there', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('cut over clip') });
    const sourceId = await importLinked({ owner, token, externalReference: 'cut-over', media: [video] });
    const previous = fakeContainer({ renditions: [FRAME], script: [runningStatus()] });
    await runSlice({ owner, port: previous.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: previous.port });
    const replacement = fakeContainer({ renditions: [FRAME], script: [doneStatus({ renditions: [FRAME] })] });
    await makeDueNow({ owner });
    await runSlice({ owner, port: replacement.port });
    expect(replacement.uploads).toEqual([{ offset: 0, length: 'cut over clip'.length }]);
    expect(replacement.starts).toHaveLength(1);
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({ status: MediaPreparationStatus.Running });
    await makeDueNow({ owner });
    await runSlice({ owner, port: replacement.port });
    expect(previous.starts).toHaveLength(1);
    expect(await jobOf({ owner, sourceId, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
  });

  it('queues the preparation of a PDF without a text layer instead of failing it, and fails it as before without the binding', async () => {
    const { owner, token } = await setupOwner();
    const scan = await storeMedia({ owner, mime: 'application/pdf', bytes: new TextEncoder().encode('scanned pdf') });
    const sourceId = await importLinked({ owner, token, externalReference: 'scan', media: [scan] });
    const container = fakeContainer({ renditions: [FRAME], script: [doneStatus({ renditions: [FRAME] })] });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    expect(container.starts).toEqual([{ mime: 'application/pdf', size: 11, extractText: false, fromPage: 1 }]);
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    expect(await jobOf({ owner, sourceId, sha256: scan })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await renditionsOf({ owner, sha256: scan })).toEqual([shaOf({ bytes: FRAME.bytes })]);
  });

  it('reads the text layer of a PDF over the document limit in the container and extracts it as one text rendition', async () => {
    const { owner, token } = await setupOwner();
    const bytes = new Uint8Array(MEDIA_DOCUMENT_MAX_BYTES + 1);
    const statement = await storeMedia({ owner, mime: 'application/pdf', bytes });
    const sourceId = await importLinked({ owner, token, externalReference: 'big-statement', media: [statement] });
    const layer = { name: TEXT_LAYER_NAME, mime: 'text/plain', bytes: new TextEncoder().encode('Extrato de dezembro com o total') };
    const container = fakeContainer({ renditions: [layer], script: [doneStatus({ renditions: [layer] })] });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    expect(container.starts).toEqual([{ mime: 'application/pdf', size: bytes.byteLength, extractText: true, fromPage: 1 }]);
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    expect(await jobOf({ owner, sourceId, sha256: statement })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await sourceTextOf({ owner, sourceId })).toContain('Extrato de dezembro com o total');
  });

  it('fails the original when the container reports a text layer over the ceiling, without reading it into the object', async () => {
    const { owner, token } = await setupOwner();
    const bytes = new Uint8Array(MEDIA_DOCUMENT_MAX_BYTES + 1);
    const statement = await storeMedia({ owner, mime: 'application/pdf', bytes });
    const sourceId = await importLinked({ owner, token, externalReference: 'huge-text-layer', media: [statement] });
    const oversized = {
      status: PreparationInstanceStatus.Done,
      reason: null,
      note: null,
      pageBatch: null,
      renditions: [{ name: TEXT_LAYER_NAME, mime: 'text/plain', size: MEDIA_PDF_TEXT_CEILING_BYTES + 1 }],
    };
    const container = fakeContainer({ renditions: [], script: [oversized] });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    expect(await jobOf({ owner, sourceId, sha256: statement })).toMatchObject({
      status: MediaJobStatus.Failed,
      lastError: `text layer is over ${MEDIA_PDF_TEXT_CEILING_BYTES} bytes`,
    });
    expect(container.downloads).toEqual([]);
  });

  it('splits a text layer of several chunks into child sources of the PDF, titled by their place, in the box of the PDF', async () => {
    const { owner, token } = await setupOwner();
    const statement = await storeMedia({ owner, mime: 'application/pdf', bytes: new Uint8Array(MEDIA_DOCUMENT_MAX_BYTES + 1) });
    const sourceId = await importLinked({ owner, token, externalReference: 'chunked-statement', media: [statement] });
    const chunks = [
      textPartOf({ name: 'text-part-1.txt', text: 'Extrato parte um girassol' }),
      textPartOf({ name: 'text-part-2.txt', text: 'Extrato parte dois xilofone' }),
    ];
    const container = fakeContainer({ renditions: chunks, script: [doneStatus({ renditions: chunks })] });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    const children = await childrenOf({ owner, sourceId });
    const [parent] = await queryBrain({ owner, sql: 'SELECT title, box_id AS boxId FROM sources WHERE id = ?', params: [sourceId] });
    expect(children.map(({ title, partIndex }) => ({ title, partIndex }))).toEqual([
      { title: textPartTitleOf({ title: String(parent?.title), index: 1, count: 2 }), partIndex: 1 },
      { title: textPartTitleOf({ title: String(parent?.title), index: 2, count: 2 }), partIndex: 2 },
    ]);
    expect(children.every(({ boxId }) => boxId === parent?.boxId)).toBe(true);
    expect(await renditionsOf({ owner, sha256: statement })).toEqual([]);
  });

  it('gives the children of a PDF in a restricted box the same restricted box', async () => {
    const { owner, token } = await setupOwner();
    expect(toolError(await callTool({ token, name: Tool.CreateBox, args: CLIENT }))).toBeNull();
    const statement = await storeMedia({ owner, mime: 'application/pdf', bytes: new Uint8Array(MEDIA_DOCUMENT_MAX_BYTES + 1) });
    const sourceId = await importLinked({
      owner,
      token,
      externalReference: 'restricted-statement',
      media: [statement],
      boxSlug: CLIENT.slug,
    });
    const chunks = [
      textPartOf({ name: 'text-part-1.txt', text: 'Contrato parte um' }),
      textPartOf({ name: 'text-part-2.txt', text: 'Contrato parte dois' }),
    ];
    const container = fakeContainer({ renditions: chunks, script: [doneStatus({ renditions: chunks })] });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    const children = await childrenOf({ owner, sourceId });
    const [firstChild] = children;
    const [box] = await queryBrain({ owner, sql: 'SELECT slug, restricted FROM boxes WHERE id = ?', params: [Number(firstChild?.boxId)] });
    expect(children).toHaveLength(2);
    expect(box).toMatchObject({ slug: CLIENT.slug, restricted: 1 });
    expect(children.every(({ boxId }) => boxId === children[0]?.boxId)).toBe(true);
  });

  it('forgets the children of a PDF with the PDF', async () => {
    const { owner, token } = await setupOwner();
    const statement = await storeMedia({ owner, mime: 'application/pdf', bytes: new Uint8Array(MEDIA_DOCUMENT_MAX_BYTES + 1) });
    const sourceId = await importLinked({ owner, token, externalReference: 'forgotten-statement', media: [statement] });
    const chunks = [
      textPartOf({ name: 'text-part-1.txt', text: 'Extrato parte um' }),
      textPartOf({ name: 'text-part-2.txt', text: 'Extrato parte dois' }),
    ];
    const container = fakeContainer({ renditions: chunks, script: [doneStatus({ renditions: chunks })] });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: noTextExtractor() });
    const childIds = (await childrenOf({ owner, sourceId })).map(({ id }) => String(id));
    expect(childIds).toHaveLength(2);
    expect(toolError(await callTool({ token, name: Tool.Forget, args: { sourceId } }))).toBeNull();
    const remaining = await queryBrain({ owner, sql: 'SELECT id FROM sources WHERE id IN (?, ?, ?)', params: [sourceId, ...childIds] });
    expect(remaining).toEqual([]);
  });

  it('downloads the renditions of a finished preparation one at a time, so they never sit in memory together', async () => {
    const { owner, token } = await setupOwner();
    const scan = await storeMedia({ owner, mime: 'application/pdf', bytes: new TextEncoder().encode('scanned pdf') });
    await importLinked({ owner, token, externalReference: 'scan-sequential', media: [scan] });
    const pages = [PAGE_ONE, PAGE_TWO, PAGE_THREE];
    const container = fakeContainer({ renditions: pages, script: [doneStatus({ renditions: pages })] });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    expect(container.downloads).toHaveLength(pages.length);
    expect(container.maxConcurrentDownloads).toBe(1);
  });

  it('extracts every page of a three-page scanned PDF into its source, each page once', async () => {
    const { owner, token } = await setupOwner();
    const scan = await storeMedia({ owner, mime: 'application/pdf', bytes: new TextEncoder().encode('scanned pdf') });
    const sourceId = await importLinked({ owner, token, externalReference: 'scan-pages', media: [scan] });
    const pages = [PAGE_ONE, PAGE_TWO, PAGE_THREE];
    const container = fakeContainer({ renditions: pages, script: [doneStatus({ renditions: pages })] });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    const sourceText = await sourceTextOf({ owner, sourceId });
    expect(sourceText).toContain(PAGE_ONE.text);
    expect(sourceText).toContain(PAGE_TWO.text);
    expect(sourceText).toContain(PAGE_THREE.text);
    expect(sourceText.split(PAGE_ONE.text)).toHaveLength(2);
    expect(await jobsOf({ owner, sourceId })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sha256: shaOf({ bytes: PAGE_ONE.bytes }), status: MediaJobStatus.Done }),
        expect.objectContaining({ sha256: shaOf({ bytes: PAGE_TWO.bytes }), status: MediaJobStatus.Done }),
        expect.objectContaining({ sha256: shaOf({ bytes: PAGE_THREE.bytes }), status: MediaJobStatus.Done }),
      ]),
    );
  });

  it('reads a long scanned PDF in batches: a batch that leaves pages keeps the original in progress, and the next start begins at the next page', async () => {
    const { owner, token } = await setupOwner();
    const scanBytes = new TextEncoder().encode('scanned pdf in two batches');
    const scan = await storeMedia({ owner, mime: 'application/pdf', bytes: scanBytes });
    const sourceId = await importLinked({ owner, token, externalReference: 'batched-scan', media: [scan] });
    const container = fakeContainer({
      renditions: [PAGE_ONE, PAGE_TWO],
      script: [
        doneStatus({ renditions: [PAGE_ONE], pageBatch: { nextPage: 2, pageTotal: 2 } }),
        doneStatus({ renditions: [PAGE_TWO], pageBatch: { nextPage: null, pageTotal: 2 } }),
      ],
    });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    expect(await jobOf({ owner, sourceId, sha256: shaOf({ bytes: scanBytes }) })).not.toMatchObject({ status: MediaJobStatus.Rendered });
    const listedBatch = toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: { offset: 0 } })) as {
      inProgress: { sourceId: string; reason: string }[];
    };
    expect(listedBatch.inProgress).toEqual([expect.objectContaining({ sourceId, reason: 'in progress, 1 of 2 pages' })]);
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port, extractor: pageTextExtractor() });
    expect(container.starts.map(({ fromPage }) => fromPage)).toEqual([1, 2]);
    expect(await jobOf({ owner, sourceId, sha256: shaOf({ bytes: scanBytes }) })).toMatchObject({
      status: MediaJobStatus.Rendered,
      lastError: null,
    });
    expect(await renditionsOf({ owner, sha256: shaOf({ bytes: scanBytes }) })).toHaveLength(2);
  });

  it('keeps video unsupported with a reason when the server cannot prepare, and oversized or convertible images by kind', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('clip') });
    const heic = await storeMedia({ owner, mime: 'image/heic', bytes: new TextEncoder().encode('heic photo') });
    await brainOf({ owner }).registerMedia({ sha256: 'a'.repeat(64), mime: 'image/png', size: SIXTEEN_MEGABYTES });
    const videoSource = await importLinked({ owner, token, externalReference: 'video', media: [video] });
    const heicSource = await importLinked({ owner, token, externalReference: 'heic', media: [heic] });
    const largeSource = await importLinked({ owner, token, externalReference: 'large', media: ['a'.repeat(64)] });
    await runSlice({ owner, port: null });
    expect(await jobOf({ owner, sourceId: videoSource, sha256: video })).toMatchObject({
      status: MediaJobStatus.Unsupported,
      lastError: MEDIA_PREPARATION_UNAVAILABLE_REASON,
    });
    expect(await jobOf({ owner, sourceId: heicSource, sha256: heic })).toMatchObject({ status: MediaJobStatus.Unsupported });
    expect(await jobOf({ owner, sourceId: largeSource, sha256: 'a'.repeat(64) })).toMatchObject({
      status: MediaJobStatus.TooLarge,
      lastError: MEDIA_PREPARATION_UNAVAILABLE_REASON,
    });
  });

  it('sends oversized audio and images and HEIC to the container when the server can prepare', async () => {
    const { owner, token } = await setupOwner();
    const heic = await storeMedia({ owner, mime: 'image/heic', bytes: new TextEncoder().encode('heic photo') });
    const sourceId = await importLinked({ owner, token, externalReference: 'heic-ok', media: [heic] });
    const container = fakeContainer({ renditions: [FRAME], script: [doneStatus({ renditions: [FRAME] })] });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    expect(container.starts).toEqual([{ mime: 'image/heic', size: 10, extractText: false, fromPage: 1 }]);
    expect(await jobOf({ owner, sourceId, sha256: heic })).toMatchObject({ status: MediaJobStatus.Rendered });
  });

  it('names the container by owner and original so two owners never share one', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('private clip') });
    await importLinked({ owner, token, externalReference: 'private', media: [video] });
    const container = fakeContainer({ renditions: [FRAME], script: [] });
    await runSlice({ owner, port: container.port });
    expect(container.instances.length).toBeGreaterThan(0);
    container.instances.forEach((instance) => expect(instance).toEqual({ ownerId: owner.ownerId, sha256: video }));
    const other = await createOwner();
    expect(preparationInstanceNameOf({ ownerId: owner.ownerId, sha256: video })).toBe(`${owner.ownerId}:${video}`);
    expect(preparationInstanceNameOf({ ownerId: other.ownerId, sha256: video })).not.toBe(
      preparationInstanceNameOf({ ownerId: owner.ownerId, sha256: video }),
    );
  });

  it('talks to the container through the object of that instance name, over the HTTP contract', async () => {
    const names: string[] = [];
    const requests: { method: string; path: string }[] = [];
    const namespace = {
      idFromName: (name: string) => {
        names.push(name);
        return name;
      },
      get: () => ({
        fetch: async (url: string, init: RequestInit) => {
          const { pathname, search } = new URL(url);
          requests.push({ method: String(init.method), path: `${pathname}${search}` });
          if (pathname === '/status') return new Response(null, { status: 404 });
          if (pathname === '/input') return Response.json({ receivedBytes: 3 });
          return new Response(null, { status: 202 });
        },
      }),
    } as unknown as NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
    const port = containerPreparationPort({ stubOf: ({ instance }) => preparationStubOf({ namespace, instance }) });
    const instance = { ownerId: 'owner-one', sha256: 'b'.repeat(64) };
    expect(await port.upload({ instance, offset: 0, mime: 'video/mp4', bytes: new Uint8Array(3).buffer })).toEqual({ receivedBytes: 3 });
    await port.start({ instance, mime: 'video/mp4', size: 3, extractText: false, fromPage: 1 });
    expect(await port.status({ instance })).toBeNull();
    expect(names).toEqual(Array.from({ length: 3 }, () => `owner-one:${'b'.repeat(64)}`));
    expect(requests).toEqual([
      { method: 'PUT', path: '/input?offset=0&mime=video%2Fmp4' },
      { method: 'POST', path: '/start' },
      { method: 'GET', path: '/status' },
    ]);
  });
});

describe('media preparation batches', () => {
  it('renders the sources of a finished preparation in one unit of work commit', async () => {
    const { owner, token } = await setupOwner();
    const bytes = new TextEncoder().encode('one document');
    const sha256 = await storeMedia({ owner, mime: 'application/pdf', bytes });
    const sourceId = await importLinked({ owner, token, externalReference: 'batch-once', media: [sha256] });
    const batches: WriteOperation[][] = [];
    await withBrain({
      owner,
      work: async (database, _storage, repositories) => {
        const unitOfWork = sqlUnitOfWork({ database });
        await unitOfWork.commit({
          operations: [
            repositories.mediaPreparationRepository.queueOperation({ sha256, at: instantOf({ clock: systemClock }) }),
            repositories.mediaPreparationRepository.doneOperation({ sha256, at: instantOf({ clock: systemClock }) }),
          ],
        });
        const recordingUnitOfWork = {
          commit: ({ operations }: { operations: WriteOperation[] }) => {
            batches.push(operations);
            return unitOfWork.commit({ operations });
          },
        };
        await runPreparation({
          repositories: { ...repositories, unitOfWork: recordingUnitOfWork },
          environment: null,
          original: { sourceId, sha256, mime: 'application/pdf', size: bytes.byteLength, attempts: 0 },
          deadline: Number.MAX_SAFE_INTEGER,
          clock: systemClock,
          random: testRandom,
        });
      },
    });
    expect(batches.map((operations) => operations.length)).toEqual([3]);
    expect(await jobOf({ owner, sourceId, sha256 })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await preparationOf({ owner, sha256 })).toMatchObject({ status: MediaPreparationStatus.Done });
  });
});

describe('attach_media with renditionOf', () => {
  it('links the original and its renditions, renders the original once and is idempotent', async () => {
    const { owner, token } = await setupOwner();
    const sourceId = await importSource({ token, externalReference: 'rendered-by-cli' });
    const original = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('original clip') });
    const frame = await storeMedia({ owner, mime: FRAME.mime, bytes: FRAME.bytes });
    const attachment = { externalReference: 'rendered-by-cli', sha256s: [frame], renditionOf: original };
    expect(toolContent(await attach({ token, attachment }))).toEqual({
      results: [{ externalReference: 'rendered-by-cli', outcome: 'attached', sourceId, reason: null, refusedMedia: [] }],
    });
    expect(await jobOf({ owner, sourceId, sha256: original })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await jobOf({ owner, sourceId, sha256: frame })).toMatchObject({ status: MediaJobStatus.Pending });
    expect(await renditionsOf({ owner, sha256: original })).toEqual([frame]);
    expect(await preparationOf({ owner, sha256: original })).toMatchObject({
      status: MediaPreparationStatus.Done,
      renderedBy: MediaRenderer.Client,
    });
    expect(toolContent(await attach({ token, attachment }))).toEqual({
      results: [{ externalReference: 'rendered-by-cli', outcome: 'unchanged', sourceId, reason: null, refusedMedia: [] }],
    });
    expect(await jobsOf({ owner, sourceId })).toHaveLength(2);
    expect(await renditionsOf({ owner, sha256: original })).toEqual([frame]);
  });

  it('turns a failed original into rendered once its renditions are attached', async () => {
    const { owner, token } = await setupOwner();
    const original = await storeMedia({ owner, mime: 'application/pdf', bytes: new TextEncoder().encode('scanned') });
    const sourceId = await importLinked({ owner, token, externalReference: 'failed-scan', media: [original] });
    await runSlice({ owner, port: null, extractor: noTextExtractor() });
    expect(await jobOf({ owner, sourceId, sha256: original })).toMatchObject({ status: MediaJobStatus.Failed });
    const page = await storeMedia({ owner, mime: 'image/png', bytes: new TextEncoder().encode('page one') });
    await attach({ token, attachment: { externalReference: 'failed-scan', sha256s: [page], renditionOf: original } });
    expect(await jobOf({ owner, sourceId, sha256: original })).toMatchObject({ status: MediaJobStatus.Rendered, lastError: null });
  });

  it('refuses an original that is not registered for this owner and a rendition of itself', async () => {
    const { owner, token } = await setupOwner();
    await importSource({ token, externalReference: 'refusals' });
    const frame = await storeMedia({ owner, mime: FRAME.mime, bytes: FRAME.bytes });
    const other = await createOwner();
    const foreign = await storeMedia({ owner: other, mime: 'video/mp4', bytes: new TextEncoder().encode('foreign clip') });
    const missing = toolContent(
      await attach({ token, attachment: { externalReference: 'refusals', sha256s: [frame], renditionOf: foreign } }),
    ) as { results: { outcome: string; reason: string | null }[] };
    expect(missing.results).toEqual([expect.objectContaining({ outcome: 'error', reason: MEDIA_ORIGINAL_NOT_UPLOADED_REASON })]);
    const itself = toolContent(
      await attach({ token, attachment: { externalReference: 'refusals', sha256s: [frame], renditionOf: frame } }),
    ) as { results: { outcome: string; reason: string | null }[] };
    expect(itself.results).toEqual([expect.objectContaining({ outcome: 'error', reason: MEDIA_RENDITION_OF_ORIGINAL_REASON })]);
    expect(await queryBrain({ owner, sql: 'SELECT COUNT(*) AS total FROM media_renditions', params: [] })).toEqual([{ total: 0 }]);
  });

  it('refuses a rendition whose type the media preparer never makes', async () => {
    const { owner, token } = await setupOwner();
    await importSource({ token, externalReference: 'odd-rendition' });
    const original = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('clip with odd rendition') });
    const notes = await storeMedia({ owner, mime: 'text/plain', bytes: new TextEncoder().encode('not a rendition') });
    const outcome = toolContent(
      await attach({ token, attachment: { externalReference: 'odd-rendition', sha256s: [notes], renditionOf: original } }),
    ) as { results: { outcome: string; reason: string | null }[] };
    expect(outcome.results).toEqual([expect.objectContaining({ outcome: 'error', reason: MEDIA_RENDITION_TYPE_REASON })]);
    expect(await renditionsOf({ owner, sha256: original })).toEqual([]);
  });

  it('refuses an original that needs no preparation', async () => {
    const { owner, token } = await setupOwner();
    await importSource({ token, externalReference: 'small-original' });
    const original = await storeMedia({ owner, mime: 'image/png', bytes: new TextEncoder().encode('small print') });
    const frame = await storeMedia({ owner, mime: FRAME.mime, bytes: FRAME.bytes });
    const outcome = toolContent(
      await attach({ token, attachment: { externalReference: 'small-original', sha256s: [frame], renditionOf: original } }),
    ) as { results: { outcome: string; reason: string | null }[] };
    expect(outcome.results).toEqual([expect.objectContaining({ outcome: 'error', reason: MEDIA_ORIGINAL_NEEDS_NO_PREPARATION_REASON })]);
    expect(await renditionsOf({ owner, sha256: original })).toEqual([]);
  });

  it('rejects a renditionOf that is not a sha256', async () => {
    const { token } = await setupOwner();
    const response = await attach({
      token,
      attachment: { externalReference: 'x', sha256s: ['c'.repeat(64)], renditionOf: 'not-a-digest' },
    });
    expect(toolError(response)).not.toBeNull();
  });

  it('never renders an original again once the server did, only linking the renditions to another source', async () => {
    const { owner, token } = await setupOwner();
    const video = await storeMedia({ owner, mime: 'video/mp4', bytes: new TextEncoder().encode('twice clip') });
    const first = await importLinked({ owner, token, externalReference: 'by-server', media: [video] });
    const second = await importSource({ token, externalReference: 'by-client' });
    const container = fakeContainer({ renditions: [FRAME], script: [doneStatus({ renditions: [FRAME] })] });
    await runSlice({ owner, port: container.port });
    await makeDueNow({ owner });
    await runSlice({ owner, port: container.port });
    const frame = shaOf({ bytes: FRAME.bytes });
    await attach({ token, attachment: { externalReference: 'by-client', sha256s: [frame], renditionOf: video } });
    expect(await preparationOf({ owner, sha256: video })).toMatchObject({
      status: MediaPreparationStatus.Done,
      renderedBy: MediaRenderer.Server,
    });
    expect(await jobOf({ owner, sourceId: first, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await jobOf({ owner, sourceId: second, sha256: video })).toMatchObject({ status: MediaJobStatus.Rendered });
    expect(await renditionsOf({ owner, sha256: video })).toEqual([frame]);
    expect(container.starts).toHaveLength(1);
  });
});

describe('extraction_status preparesMedia', () => {
  function handlerOf({ preparesMedia, database }: { preparesMedia: boolean; database: RoleContext['database'] }) {
    const handlers = new Map<
      string,
      (args: {
        offset: number;
        awaitingOffset: number;
        pendingOffset: number;
        unsupportedOffset: number;
        notImportedOffset: number;
      }) => Promise<{ content: { text: string }[] }>
    >();
    const server = {
      registerTool: (
        name: string,
        _config: unknown,
        handler: (args: {
          offset: number;
          awaitingOffset: number;
          pendingOffset: number;
          unsupportedOffset: number;
          notImportedOffset: number;
        }) => Promise<{ content: { text: string }[] }>,
      ) => handlers.set(name, handler),
    } as unknown as McpServer;
    registerOwnerMediaTools({
      server,
      context: {
        database,
        notImportedRepository: sqlNotImportedRepository({ database }),
        mediaJobRepository: sqlMediaJobRepository({ database }),
        mediaPreparationRepository: sqlMediaPreparationRepository({ database }),
        edgeJobs: sqlEdgeJobRepository({ database }),
        crossBoxCountRepository: sqlCrossBoxCountRepository({ database }),
        edgeSources: sqlEdgeSourceCatalog({ database }),
        preparesMedia,
        clock: systemClock,
        spendLedger: memorySpendLedger(),
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
        ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
        scope: { role: AgentRole.Owner, allowedBoxes: null },
      } as unknown as RoleContext,
    });
    const handler = handlers.get(Tool.ExtractionStatus);
    if (handler === undefined) throw new Error('extraction_status is not registered');
    return handler;
  }

  it.each([true, false])('reports preparesMedia %s from the binding of the context', async (preparesMedia) => {
    const owner = await createOwner();
    const text = await withBrain({
      owner,
      work: async (database) =>
        String(
          (
            await handlerOf({ preparesMedia, database })({
              offset: 0,
              awaitingOffset: 0,
              pendingOffset: 0,
              unsupportedOffset: 0,
              notImportedOffset: 0,
            })
          ).content[0]?.text,
        ),
    });
    expect(JSON.parse(text)).toMatchObject({ preparesMedia });
  });

  it('is true for a brain served with the media preparer binding', async () => {
    const { token } = await setupOwner();
    expect(toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: { offset: 0 } }))).toMatchObject({ preparesMedia: true });
  });
});

describe('html text extraction', () => {
  const PAGE = `<html><head><title>Fatura</title><style>.a{color:red}</style><script>var secret = 1;</script></head>
    <body><noscript>enable js</noscript><template><p>hidden</p></template>
    <h1>Titulo</h1><p>Primeira &amp; segunda</p><div>Bloco<span> inline</span></div><ul><li>um</li><li>dois</li></ul>linha<br>quebrada</body></html>`;

  it('drops script, style, noscript and template content and puts newlines around block elements', async () => {
    const text = await htmlTextOf({ bytes: new TextEncoder().encode(PAGE).buffer as ArrayBuffer });
    expect(text).toBe('Fatura\nTitulo\nPrimeira & segunda\nBloco inline\num\ndois\nlinha\nquebrada');
  });

  it('is what the Workers AI extractor uses for html and xhtml, without calling toMarkdown', async () => {
    const ai = { toMarkdown: async () => Promise.reject(new Error('toMarkdown must not be called')) } as unknown as Ai;
    const extractor = workersAiExtractor({ ai, pause: systemPause, ownerLanguage: TEST_OWNER_LANGUAGE });
    const bytes = new TextEncoder().encode('<p>Ola</p><script>x</script>').buffer as ArrayBuffer;
    const results = await Promise.all(
      ['text/html', 'application/xhtml+xml'].map((mime) => extractor.extract({ bytes, mime, kind: MediaKind.Document, name: 'page' })),
    );
    expect(results).toEqual([
      { outcome: ExtractionOutcome.Text, text: 'Ola' },
      { outcome: ExtractionOutcome.Text, text: 'Ola' },
    ]);
  });
});

describe('pdf markdown extraction', () => {
  const SCANNED_MARKDOWN = [
    '# scanned-3p',
    '',
    '## Metadata',
    '',
    '- PDFFormatVersion=1.4',
    '- Title=Digitalizado relatorio',
    '- Producer=ScanSoft',
    '- CreationDate=D:20261218160154',
    '',
    '',
    '## Contents',
    '',
    '### Page 1',
    '',
    '',
    '### Page 2',
    '',
    '',
    '### Page 3',
    '',
  ].join('\n');

  function pdfAiReturning({ data }: { data: string }): Ai {
    return { toMarkdown: async () => [{ name: 'scan', mimeType: 'application/pdf', data }] } as unknown as Ai;
  }

  function pdfInput(): { bytes: ArrayBuffer; mime: string; kind: MediaKind; name: string } {
    return {
      bytes: new TextEncoder().encode('scanned pdf').buffer as ArrayBuffer,
      mime: 'application/pdf',
      kind: MediaKind.Document,
      name: 'sha',
    };
  }

  it('reports no text for a scanned PDF whose markdown holds only its metadata and page headings', async () => {
    const extractor = workersAiExtractor({
      ai: pdfAiReturning({ data: SCANNED_MARKDOWN }),
      pause: systemPause,
      ownerLanguage: TEST_OWNER_LANGUAGE,
    });
    expect(await extractor.extract(pdfInput())).toEqual({ outcome: ExtractionOutcome.NoText });
  });

  it('keeps the page body of a PDF with a text layer and drops its metadata and page headings', async () => {
    const data = SCANNED_MARKDOWN.replace('### Page 1\n', '### Page 1\n\nPrimeira pagina com texto.\n');
    const extractor = workersAiExtractor({ ai: pdfAiReturning({ data }), pause: systemPause, ownerLanguage: TEST_OWNER_LANGUAGE });
    const extracted = await extractor.extract(pdfInput());
    expect(extracted.outcome).toBe(ExtractionOutcome.Text);
    expect(extracted.outcome === ExtractionOutcome.Text && extracted.text.trim()).toBe('Primeira pagina com texto.');
  });
});
