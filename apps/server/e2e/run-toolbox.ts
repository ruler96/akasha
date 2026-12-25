import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { MediaType, Tool } from '@akasha/core';
import { readFile } from 'node:fs/promises';
import { MEDIA_ROUTE, MEDIA_PREPARATION_PART_BYTES, RESOURCE_ROUTE } from '../src/constants';
import {
  BOX,
  EVENT_DATA_PREFIX,
  type Fixture,
  INLINE_LABEL_SUFFIX,
  JSON_TYPE,
  MARKER_TERM,
  type MediaFixture,
  ORIGINAL_DATE,
  type Toolbox,
} from './run-constants';
import { ORIGIN } from './run-environment';
import { readPart } from './run-fixtures';
import { httpFetch } from './run-processes';

async function readProtocolBody({
  response,
}: {
  response: Response;
}): Promise<{ result?: { content: { text: string }[]; isError?: boolean } }> {
  const text = await response.text();
  const dataLine = text.split('\n').find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) return JSON.parse(text);
  return JSON.parse(dataLine.slice(EVENT_DATA_PREFIX.length));
}

export function toolboxOf({ accessToken, ownerId }: { accessToken: string; ownerId: string }): Toolbox {
  return {
    ownerId,
    call: async ({ name, args }) => {
      const response = await httpFetch(`${ORIGIN}${RESOURCE_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': JSON_TYPE, accept: `${JSON_TYPE}, text/event-stream`, authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const body = await readProtocolBody({ response });
      const text = body.result?.content[0]?.text;
      if (text === undefined || body.result?.isError === true) throw new Error(`${name} failed: ${text}`);
      const start = text.indexOf('{');
      return JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));
    },
  };
}

export async function queryRows({
  ownerId,
  sql,
  params,
}: {
  ownerId: string;
  sql: string;
  params: (string | number)[];
}): Promise<Record<string, number | string>[]> {
  const response = await httpFetch(`${ORIGIN}/e2e/rows`, { method: 'POST', body: JSON.stringify({ ownerId, sql, params }) });
  return (await response.json()) as Record<string, number | string>[];
}

function authorized({ accessToken }: { accessToken: string }): Record<string, string> {
  return { authorization: `Bearer ${accessToken}` };
}

export async function putSingle({
  fixture,
  directory,
  accessToken,
}: {
  fixture: MediaFixture;
  directory: string;
  accessToken: string;
}): Promise<void> {
  const body = await readFile(join(directory, fixture.file));
  const response = await httpFetch(`${ORIGIN}${MEDIA_ROUTE}/${fixture.sha256}`, {
    method: 'PUT',
    headers: { ...authorized({ accessToken }), 'content-type': fixture.mime },
    body: new Uint8Array(body),
  });
  if (!response.ok) throw new Error(`Upload of ${fixture.file} failed: ${response.status} ${await response.text()}`);
}

export async function putMultipart({
  fixture,
  directory,
  accessToken,
}: {
  fixture: MediaFixture;
  directory: string;
  accessToken: string;
}): Promise<void> {
  const path = join(directory, fixture.file);
  const base = `${ORIGIN}${MEDIA_ROUTE}/${fixture.sha256}/uploads`;
  const created = await httpFetch(base, { method: 'POST', headers: { ...authorized({ accessToken }), 'content-type': fixture.mime } });
  const { uploadId } = (await created.json()) as { uploadId: string };
  const offsets = Array.from(
    { length: Math.ceil(fixture.size / MEDIA_PREPARATION_PART_BYTES) },
    (_, index) => index * MEDIA_PREPARATION_PART_BYTES,
  );
  const parts = await offsets.reduce<Promise<{ partNumber: number; etag: string }[]>>(async (previous, from, index) => {
    const finished = await previous;
    const body = await readPart({ path, from, length: Math.min(MEDIA_PREPARATION_PART_BYTES, fixture.size - from) });
    const response = await httpFetch(`${base}/${encodeURIComponent(uploadId)}/${index + 1}`, {
      method: 'PUT',
      headers: authorized({ accessToken }),
      body: new Uint8Array(body),
    });
    if (!response.ok) throw new Error(`Part ${index + 1} failed: ${response.status}`);
    return [...finished, (await response.json()) as { partNumber: number; etag: string }];
  }, Promise.resolve([]));
  const completed = await httpFetch(`${base}/${encodeURIComponent(uploadId)}/complete`, {
    method: 'POST',
    headers: { ...authorized({ accessToken }), 'content-type': JSON_TYPE },
    body: JSON.stringify({ parts }),
  });
  if (!completed.ok) throw new Error(`Complete failed: ${completed.status} ${await completed.text()}`);
}

export function labelOf({ fixture }: { fixture: Fixture }): string {
  return fixture.file === null ? `${fixture.sourceType}${INLINE_LABEL_SUFFIX}` : fixture.file;
}

export async function importFixture({ toolbox, fixture }: { toolbox: Toolbox; fixture: Fixture }): Promise<string> {
  const label = labelOf({ fixture });
  const outcome = (await toolbox.call({
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference: `e2e-${label}`,
          originalDate: ORIGINAL_DATE,
          box: BOX.slug,
          sourceType: fixture.sourceType,
          title: `Nota ${label}`,
          text: fixture.file === null ? `Nota de teste ${label} ${MARKER_TERM}` : `Nota de teste ${label}`,
          model: 'e2e',
          media: fixture.sha256 === null ? [] : [fixture.sha256],
        },
      ],
    },
  })) as { results: { sourceId: string | null; reason: string | null }[] };
  const [result] = outcome.results;
  if (result === undefined || result.sourceId === null) throw new Error(`Import of ${label} failed: ${result?.reason}`);
  return result.sourceId;
}

export async function putBytes({ bytes, mime, accessToken }: { bytes: Buffer; mime: string; accessToken: string }): Promise<string> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const response = await httpFetch(`${ORIGIN}${MEDIA_ROUTE}/${sha256}`, {
    method: 'PUT',
    headers: { ...authorized({ accessToken }), 'content-type': mime },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) throw new Error(`Upload of ${mime} failed: ${response.status} ${await response.text()}`);
  return sha256;
}

export async function importOneItem({
  toolbox,
  externalReference,
  text,
  media,
}: {
  toolbox: Toolbox;
  externalReference: string;
  text: string;
  media: string[];
}): Promise<{ outcome: string; sourceId: string | null; reason: string | null; refusedMedia: { sha256: string; reason: string }[] }> {
  const outcome = (await toolbox.call({
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference,
          originalDate: ORIGINAL_DATE,
          box: BOX.slug,
          sourceType: MediaType.Note,
          title: `Nota ${externalReference}`,
          text,
          model: 'e2e',
          media,
        },
      ],
    },
  })) as {
    results: { outcome: string; sourceId: string | null; reason: string | null; refusedMedia: { sha256: string; reason: string }[] }[];
  };
  const [result] = outcome.results;
  if (result === undefined) throw new Error(`Import of ${externalReference} returned no result`);
  return result;
}
