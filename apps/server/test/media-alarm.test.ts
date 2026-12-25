import { htmlTextPortOf } from '../src/index';
import { unavailablePreparationOf } from './adapters/unavailable-preparation';
import {
  AgentRole,
  Domain,
  EmbedOutcomeKind,
  type Embedder,
  ExtractionOutcome,
  MediaType,
  ProviderFailureKind,
  Sensitivity,
  Tool,
  type ExtractionInput,
  type MediaTextExtractor,
} from '@akasha/core';
import { testEnvironment } from './adapters/test-worker';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { queryBrain } from './adapters/brain';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { HASHING_EMBEDDER } from './hashing-embedder';
import { createOwner, type TestOwner } from './owners';
import { armMediaAlarm, armSourceEmbedder } from './worker-entry';
import { mediaKeyOf } from '../src/media-key';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const ORIGINAL_DATE = '2026-03-04';
const EXTRACTED_TEXT = 'texto extraido pelo alarme';
const PNG_MIME = 'image/png';
const PENDING_STATUS = 'pending';
const DONE_STATUS = 'done';
const MAX_STATUS_POLLS = 200;
const NEGATIVE_WAIT_TIMEOUT_MILLISECONDS = 20_000;

function brainOf({ owner }: { owner: TestOwner }) {
  return testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(owner.ownerId));
}

async function setupOwner(): Promise<{ owner: TestOwner; token: string }> {
  const owner = await createOwner();
  const { access_token: token } = await obtainToken({ owner, role: AgentRole.Owner });
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: CAREER }))).toBeNull();
  return { owner, token };
}

async function storeImage({ owner }: { owner: TestOwner }): Promise<string> {
  const bytes = new TextEncoder().encode('imagem de teste do alarme');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await testEnvironment.MEDIA.put(mediaKeyOf({ ownerId: owner.ownerId, sha256 }), bytes, { httpMetadata: { contentType: PNG_MIME } });
  await brainOf({ owner }).registerMedia({ sha256, mime: PNG_MIME, size: bytes.byteLength });
  return sha256;
}

async function importWithMedia({ token, sha256 }: { token: string; sha256: string }): Promise<string> {
  const response = await callTool({
    token,
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference: 'alarm-note',
          originalDate: ORIGINAL_DATE,
          box: CAREER.slug,
          sourceType: MediaType.Note,
          title: 'Nota com imagem',
          text: 'Nota com anexo para o alarme',
          model: 'media-alarm-test',
          media: [sha256],
        },
      ],
    },
  });
  expect(toolError(response)).toBeNull();
  const [result] = (toolContent(response) as { results: { sourceId: string | null }[] }).results;
  if (result === undefined || result.sourceId === null) throw new Error('import did not create a source');
  return result.sourceId;
}

async function jobStatusOf({ owner, sourceId }: { owner: TestOwner; sourceId: string }): Promise<string> {
  const [job] = await queryBrain({
    owner,
    sql: 'SELECT status FROM media_jobs WHERE source_id = ?',
    params: [sourceId],
  });
  if (job === undefined) throw new Error('no media job for source');
  return job.status as string;
}

async function observedJobStatus({ owner, sourceId, status }: { owner: TestOwner; sourceId: string; status: string }): Promise<string> {
  const observed = await Array.from({ length: MAX_STATUS_POLLS }).reduce<Promise<string>>(async (previous, _, index) => {
    const current = await previous;
    if (current === status || index === MAX_STATUS_POLLS - 1) return current;
    return jobStatusOf({ owner, sourceId });
  }, jobStatusOf({ owner, sourceId }));
  return observed;
}

function recordingExtractor(): { extractor: MediaTextExtractor; calls: ExtractionInput[] } {
  const calls: ExtractionInput[] = [];
  const extractor: MediaTextExtractor = {
    async extract(input: ExtractionInput) {
      calls.push(input);
      return { outcome: ExtractionOutcome.Text, text: EXTRACTED_TEXT };
    },
  };
  return { extractor, calls };
}

const FAILING_EMBEDDER: Embedder = {
  model: 'failing-test',
  dimension: 64,
  embed: async () => ({ outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.ProviderDown }),
};

describe('media alarm', () => {
  afterEach(() => {
    armMediaAlarm({ dependencies: null });
    armSourceEmbedder({ embedder: HASHING_EMBEDDER });
  });

  it('runs media extraction when the embedding backfill fails', async () => {
    const { owner, token } = await setupOwner();
    const sha256 = await storeImage({ owner });
    const { extractor, calls } = recordingExtractor();

    armSourceEmbedder({ embedder: FAILING_EMBEDDER });
    armMediaAlarm({ dependencies: { extractor, htmlText: htmlTextPortOf(), port: unavailablePreparationOf() } });
    const sourceId = await importWithMedia({ token, sha256 });

    expect(await observedJobStatus({ owner, sourceId, status: DONE_STATUS })).toBe(DONE_STATUS);
    expect(calls.map((input) => input.kind)).toEqual(['image']);
  });

  it('runs the extractor the alarm is wired with on linked media', async () => {
    const { owner, token } = await setupOwner();
    const sha256 = await storeImage({ owner });
    const { extractor, calls } = recordingExtractor();

    armMediaAlarm({ dependencies: { extractor, htmlText: htmlTextPortOf(), port: unavailablePreparationOf() } });
    const sourceId = await importWithMedia({ token, sha256 });

    expect(await observedJobStatus({ owner, sourceId, status: DONE_STATUS })).toBe(DONE_STATUS);
    expect(calls.map((input) => input.kind)).toEqual(['image']);
  });

  it(
    'does nothing when no dependencies are armed',
    async () => {
      const { owner, token } = await setupOwner();
      const sha256 = await storeImage({ owner });
      armMediaAlarm({ dependencies: null });
      const sourceId = await importWithMedia({ token, sha256 });

      expect(await observedJobStatus({ owner, sourceId, status: DONE_STATUS })).toBe(PENDING_STATUS);
    },
    NEGATIVE_WAIT_TIMEOUT_MILLISECONDS,
  );
});
