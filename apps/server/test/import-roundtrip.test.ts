import { createHash } from 'node:crypto';
import {
  AgentRole,
  defaultBoxSlug,
  Domain,
  ExportRecordKind,
  importBatchesOf,
  isSymmetricRelation,
  MediaType,
  RelationKind,
  replayOf,
  Sensitivity,
  Tool,
  type ReplayBox,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { MEDIA_ROUTE } from '../src/constants';
import { callTool, obtainToken, ORIGIN_ADDRESS, toolContent, toolError } from './client';
import { exportEverything, exportPageOf, type ExportedRecord } from './export-everything';
import { createOwner, type TestOwner } from './owners';
import { workerFetch } from './adapters/runtime-harness';

type Signature = Record<string, string[]>;
type Counts = { created: number; skipped: number; superseded: number; error: number };
type Imported = { counts: Counts };

const CLIENT_BOX = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const BYTES = new TextEncoder().encode('bytes of the contract photo');
const MEDIA_SHA = createHash('sha256').update(BYTES).digest('hex');
const MEDIA_MIME = 'image/jpeg';
const DROPPED_FIELDS = ['id', 'ingestedAt', 'queuedAt', 'createdAt', 'storageKey', 'evidenceId', 'position', 'nextAttemptAt', 'updatedAt'];
const REFERENCE_FIELDS = ['sourceId', 'originSourceId'];

const PEOPLE = [
  { canonical: 'Ana Souza', mention: 'Ana' },
  { canonical: 'Ana Souza', mention: 'A. Souza' },
  { canonical: 'Bruno Lima', mention: 'Bruno' },
];

const ITEMS = [
  {
    externalReference: 'notion:roadmap',
    originalDate: '2019-03-04',
    box: 'work-personal',
    sourceType: MediaType.Note,
    title: 'Roadmap',
    text: 'Roadmap for the quarter\nAna leads it with Bruno',
    model: 'importer-test',
    people: PEOPLE,
    facts: [
      {
        subject: 'Ana Souza',
        predicate: 'role',
        object: 'designer',
        validFrom: '2018-01-01',
        validTo: '2019-03-04',
        confidence: 0.5,
        status: 'rejected',
      },
      { subject: 'Ana Souza', predicate: 'role', object: 'product lead', validFrom: '2019-03-04', confidence: 0.9, status: 'accepted' },
      { subject: 'Bruno Lima', predicate: 'role', object: 'engineer', validFrom: '2019-03-04', confidence: 0.7 },
    ],
    relationships: [
      {
        from: 'Ana Souza',
        relation: RelationKind.WorksWith,
        to: 'Bruno Lima',
        validFrom: '2019-03-04',
        confidence: 0.8,
        evidence: 'Ana leads it with Bruno',
        status: 'accepted',
      },
      {
        from: 'Bruno Lima',
        relation: RelationKind.ClientOf,
        to: 'Ana Souza',
        label: 'consulting',
        validFrom: '2019-05-01',
        validTo: '2020-05-01',
        confidence: 0.6,
        evidence: 'Bruno buys consulting',
      },
    ],
    dates: [{ iso: '2019-06-01', what: 'Roadmap review' }],
    commitments: [{ who: 'Ana Souza', what: 'Send the roadmap', due: '2030-01-01', status: 'done' }],
    media: [MEDIA_SHA],
  },
  {
    externalReference: 'drive:vault',
    originalDate: '2020-02-02',
    box: CLIENT_BOX.slug,
    sourceType: MediaType.Email,
    title: 'Vault note',
    text: 'Holding company paperwork, nothing else',
    model: 'importer-test',
    url: 'https://example.com/vault',
  },
  {
    externalReference: 'obsidian:home',
    originalDate: '2021-07-08',
    box: 'home-personal',
    sourceType: MediaType.Note,
    title: 'Garden',
    text: 'Plant the orchids in spring',
    model: 'importer-test',
  },
];

async function tokenOf({ owner }: { owner: TestOwner }): Promise<string> {
  return (await obtainToken({ owner, role: AgentRole.Owner })).access_token;
}

async function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<unknown> {
  const response = await callTool({ token, name, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response);
}

async function uploadMedia({ token }: { token: string }): Promise<void> {
  const response = await workerFetch(`${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${MEDIA_SHA}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': MEDIA_MIME, 'content-length': String(BYTES.length) },
    body: BYTES,
  });
  expect(response.ok).toBe(true);
}

async function importAll({ token, items }: { token: string; items: unknown[] }): Promise<Imported[]> {
  return Promise.all(
    importBatchesOf({ items }).map((batch) => call({ token, name: Tool.ImportSources, args: { items: batch } }) as Promise<Imported>),
  );
}

function nameOf({ names, value }: { names: Map<unknown, string>; value: unknown }): unknown {
  return names.has(value) ? names.get(value) : value;
}

function signatureOf({ records }: { records: ExportedRecord[] }): Signature {
  const boxSlugs = new Map(records.filter((record) => record.record === ExportRecordKind.Box).map((box) => [box.id, box.slug as string]));
  const entityNames = new Map(
    records.filter((record) => record.record === ExportRecordKind.Entity).map((entity) => [entity.id, entity.canonicalName as string]),
  );
  const sourceReferences = new Map(
    records.filter((record) => record.record === ExportRecordKind.Source).map((source) => [source.id, source.externalReference as string]),
  );
  const normalized = records.map((record) => {
    const entries = Object.entries(record)
      .filter(([key]) => !DROPPED_FIELDS.includes(key))
      .map(([key, value]): [string, unknown] => {
        if (key === 'boxId') return [key, nameOf({ names: boxSlugs, value })];
        if (key.endsWith('EntityId') || key === 'entityId') return [key, nameOf({ names: entityNames, value })];
        if (REFERENCE_FIELDS.includes(key)) return [key, nameOf({ names: sourceReferences, value })];
        return [key, value];
      });
    const sorted = Object.fromEntries(entries.sort(([first], [second]) => first.localeCompare(second)));
    const isSymmetricEdge = record.record === ExportRecordKind.Edge && isSymmetricRelation({ relation: record.relation as RelationKind });
    if (!isSymmetricEdge) return sorted;
    const [from, to] = [sorted.fromEntityId as string, sorted.toEntityId as string].sort();
    return { ...sorted, fromEntityId: from, toEntityId: to };
  });
  return normalized.reduce<Signature>((grouped, entry) => {
    const kind = String(entry.record);
    const previous = grouped[kind];
    return { ...grouped, [kind]: previous === undefined ? [JSON.stringify(entry)] : [...previous, JSON.stringify(entry)] };
  }, {});
}

function stableSignature({ records }: { records: ExportedRecord[] }): Signature {
  return Object.fromEntries(Object.entries(signatureOf({ records })).map(([kind, entries]) => [kind, [...entries].sort()]));
}

function isDefaultBox({ box }: { box: ReplayBox }): boolean {
  return box.slug === defaultBoxSlug({ domain: box.domain, sensitivity: box.sensitivity });
}

describe('export, import and export again', () => {
  it('rebuilds the same brain in another owner and replays idempotently', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await call({ token: sourceToken, name: Tool.CreateBox, args: CLIENT_BOX });
    await uploadMedia({ token: sourceToken });
    const first = await importAll({ token: sourceToken, items: ITEMS });
    expect(first.map((batch) => batch.counts)).toEqual([{ created: 3, created_with_exceptions: 0, skipped: 0, superseded: 0, error: 0 }]);
    const original = await exportEverything({ token: sourceToken, limit: 7 });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const replay = replayOf({ records: original });
    expect(replay.items).toHaveLength(ITEMS.length);
    await Promise.all(
      replay.boxes
        .filter((box) => !isDefaultBox({ box }))
        .map((box) =>
          call({
            token: targetToken,
            name: Tool.CreateBox,
            args: { slug: box.slug, name: box.name, domain: box.domain, sensitivity: box.sensitivity, restricted: box.restricted === 1 },
          }),
        ),
    );
    await uploadMedia({ token: targetToken });
    const replayed = await importAll({ token: targetToken, items: replay.items });
    expect(replayed.map((batch) => batch.counts)).toEqual([
      { created: 3, created_with_exceptions: 0, skipped: 0, superseded: 0, error: 0 },
    ]);

    const rebuilt = await exportEverything({ token: targetToken, limit: 7 });
    const originalSignature = stableSignature({ records: original });
    const rebuiltSignature = stableSignature({ records: rebuilt });
    expect(Object.keys(rebuiltSignature).sort()).toEqual(Object.keys(originalSignature).sort());
    Object.keys(originalSignature).forEach((kind) => expect(rebuiltSignature[kind], kind).toEqual(originalSignature[kind]));
    expect(originalSignature[ExportRecordKind.Fact]).toHaveLength(3);
    expect(originalSignature[ExportRecordKind.Edge]).toHaveLength(2);
    expect(originalSignature[ExportRecordKind.SourceMedia]).toHaveLength(1);

    const again = await importAll({ token: targetToken, items: replay.items });
    expect(again.map((batch) => batch.counts)).toEqual([{ created: 0, created_with_exceptions: 0, skipped: 3, superseded: 0, error: 0 }]);
    expect((await exportPageOf({ token: targetToken })).counts).toEqual((await exportPageOf({ token: sourceToken })).counts);
  });
});
