import { type Fetcher, type ExportedRecord } from '@akasha/client';
import {
  CURRENT_EXPORT_FORMAT,
  CommitmentStatus,
  Domain,
  EntityKind,
  ExportRecordKind,
  FactStatus,
  MediaType,
  RelationKind,
  Sensitivity,
  Tool,
  TAG_LINE_END,
  UNTRUSTED_CLOSING_TAG,
  UNTRUSTED_NOTICE,
  UNTRUSTED_OPENING_TAG,
} from '@akasha/core';
import { createFakeBrainConnection } from '@akasha/core/test-support';
import { cliBrainPortsOf } from '../adapters/cli-brain-ports';
import { toolRequestOf, type ToolRequest } from './tool-envelope';

export const TOKEN = 'test-token';
export const SERVER_URL = 'https://akasha.example/mcp';
const FAKE_PAGE_SIZE = 4;

export const FAKE_RECORDS: ExportedRecord[] = [
  {
    record: ExportRecordKind.Box,
    id: 1,
    slug: 'work-personal',
    name: 'Work',
    description: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    restricted: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
  },
  {
    record: ExportRecordKind.Box,
    id: 2,
    slug: 'vault',
    name: 'Vault',
    description: 'Secrets',
    domain: Domain.Legal,
    sensitivity: Sensitivity.Secret,
    restricted: 1,
    createdAt: '2026-01-02T00:00:00.000Z',
    archivedAt: null,
  },
  {
    record: ExportRecordKind.Source,
    id: 'source-roadmap-0001',
    mediaType: MediaType.Note,
    contentHash: 'a'.repeat(64),
    ingestedAt: '2026-12-01T10:00:00.000Z',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
    injectionSuspected: 0,
    title: 'Roadmap review: Q1',
    occurredAt: '2026-11-30',
    url: null,
    originalDate: '2019-03-04',
    externalReference: 'notion:roadmap',
    supersededBy: null,
    partOfSourceId: null,
    partIndex: null,
    intakeModel: 'claude-app',
    text: 'Marta Dias leads the roadmap review.',
  },
  {
    record: ExportRecordKind.Source,
    id: 'source-vault-0002',
    mediaType: MediaType.Note,
    contentHash: 'b'.repeat(64),
    ingestedAt: '2026-12-02T10:00:00.000Z',
    domain: Domain.Legal,
    sensitivity: Sensitivity.Secret,
    boxId: 2,
    injectionSuspected: 0,
    title: 'Vault memo',
    occurredAt: null,
    url: 'https://example.com/memo',
    originalDate: null,
    externalReference: null,
    supersededBy: null,
    partOfSourceId: null,
    partIndex: null,
    intakeModel: 'claude-app',
    text: null,
  },
  {
    record: ExportRecordKind.Evidence,
    id: 1,
    sourceId: 'source-roadmap-0001',
    evidenceKind: 'excerpt',
    quote: 'Marta Dias leads the roadmap review.',
    isoDate: null,
  },
  { record: ExportRecordKind.Entity, id: 10, createdAt: '2026-12-18T09:00:00.000Z' },
  {
    record: ExportRecordKind.EntityName,
    entityId: 10,
    name: 'Marta Dias',
    normalizedName: 'marta dias',
    kind: EntityKind.Person,
    originSourceId: 'source-roadmap-0001',
    createdAt: '2026-12-18T09:00:00.000Z',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
  { record: ExportRecordKind.Entity, id: 11, createdAt: '2026-12-18T09:00:00.000Z' },
  {
    record: ExportRecordKind.EntityName,
    entityId: 11,
    name: 'Paulo Reis',
    normalizedName: 'paulo reis',
    kind: EntityKind.Person,
    originSourceId: 'source-roadmap-0001',
    createdAt: '2026-12-18T09:00:00.000Z',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
  {
    record: ExportRecordKind.Alias,
    normalizedAlias: 'marta',
    alias: 'Marta',
    entityId: 10,
    originSourceId: 'source-roadmap-0001',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
  {
    record: ExportRecordKind.Fact,
    id: 100,
    subjectEntityId: 10,
    predicate: 'role',
    objectText: 'product lead',
    validFrom: '2026-01-01',
    validTo: null,
    confidence: 0.9,
    status: FactStatus.Accepted,
    sourceId: 'source-roadmap-0001',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
  {
    record: ExportRecordKind.Fact,
    id: 101,
    subjectEntityId: 10,
    predicate: 'role',
    objectText: 'designer',
    validFrom: '2025-01-01',
    validTo: '2026-01-01',
    confidence: 0.5,
    status: FactStatus.Rejected,
    sourceId: 'source-roadmap-0001',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
  {
    record: ExportRecordKind.Edge,
    id: 200,
    fromEntityId: 11,
    toEntityId: 10,
    relation: RelationKind.WorksWith,
    label: null,
    validFrom: '2026-01-01',
    validTo: null,
    confidence: 0.8,
    status: FactStatus.Proposed,
    evidence: 'Paulo works with Marta',
    sourceId: 'source-roadmap-0001',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
  {
    record: ExportRecordKind.Commitment,
    id: 300,
    ownerEntityId: 10,
    description: 'Send the roadmap',
    dueDate: '2026-12-31',
    status: CommitmentStatus.Open,
    sourceId: 'source-roadmap-0001',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId: 1,
  },
];

export function countsOf({ records }: { records: ExportedRecord[] }): Record<ExportRecordKind, number> {
  return Object.fromEntries(
    Object.values(ExportRecordKind).map((kind) => [kind, records.filter((record) => record.record === kind).length]),
  ) as Record<ExportRecordKind, number>;
}

export type FakeServer = { fetcher: Fetcher; brain: ReturnType<typeof createFakeBrainConnection> };

export function createFakeServer({
  records = FAKE_RECORDS,
  announced = records,
  media = {},
}: {
  records?: ExportedRecord[];
  announced?: ExportedRecord[];
  media?: Record<string, string>;
}): FakeServer {
  async function answerTextOf({ toolArguments }: ToolRequest): Promise<string> {
    const cursor = typeof toolArguments.cursor === 'string' ? toolArguments.cursor : null;
    const start = cursor === null ? 0 : Number(cursor);
    const end = start + FAKE_PAGE_SIZE;
    return JSON.stringify({
      format: cursor === null ? CURRENT_EXPORT_FORMAT : undefined,
      records: records.slice(start, end),
      nextCursor: end >= records.length ? null : String(end),
      counts: cursor === null ? countsOf({ records: announced }) : null,
    });
  }
  const fetcher: Fetcher = async (input, init) => {
    const mediaMatch = /\/media\/([0-9a-f]{64})$/.exec(String(input));
    const served = mediaMatch === null || mediaMatch[1] === undefined ? undefined : media[mediaMatch[1]];
    if (mediaMatch !== null) return served === undefined ? new Response('missing', { status: 404 }) : new Response(served);
    const request = toolRequestOf({ init });
    const wrapped = [
      UNTRUSTED_NOTICE,
      `${UNTRUSTED_OPENING_TAG} tool="${Tool.ExportRecords}"${TAG_LINE_END}${await answerTextOf(request)}\n${UNTRUSTED_CLOSING_TAG}`,
    ].join('\n');
    const result = { content: [{ type: 'text', text: wrapped }] };
    return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result })}\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  const brain = createFakeBrainConnection({
    answerTextOf,
    media: cliBrainPortsOf({ session: { serverUrl: SERVER_URL, token: TOKEN }, fetcher }).brain.media,
  });
  return { fetcher, brain };
}
