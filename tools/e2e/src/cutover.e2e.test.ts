import { mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  ConnectionBoxMode,
  CURRENT_EXPORT_FORMAT,
  Domain,
  MediaType,
  Sensitivity,
  Tool,
  restoreBatchesOf,
  restoreRecordSchema,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const WORK = { slug: 'work-personal', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const LEGAL = { slug: 'legal-secret', domain: Domain.Legal, sensitivity: Sensitivity.Secret };
const WORK_TEXT = 'Marta Dias leads the roadmap review';
const LEGAL_TEXT = 'Marta Dias signs CLAUSE_SECRET_TERMS';
const WORK_MARKER = 'roadmap review';
const LEGAL_MARKER = 'CLAUSE_SECRET_TERMS';
const SEARCH_TERMS = ['Marta'];
const SEARCH_LIMIT = 50;
const SCORE_PATTERN = /"score":\s*[0-9.e-]+/g;
const TIMINGS_PATTERN = /"timings":\{[^}]*\},?/g;
const IDENTIFIER_PATTERN = /"(entityId|id|boxId)":\s*[0-9]+/g;
const EXPORT_PAGE_LIMIT = 100;

type ExportPage = { records: unknown[]; nextCursor: string | null };
type SearchHit = { snippet: string };
type SearchSource = { box: string; hits: SearchHit[] };
type SearchOutcome = { sources: SearchSource[] };

let directory: string;
let server: RunningServer;
let ownerBrowser: SignedInBrowser;
let restoredBrowser: SignedInBrowser;

async function exportedRecordsOf({ token }: { token: string }): Promise<unknown[]> {
  const collect = async ({ cursor, records }: { cursor: string | undefined; records: unknown[] }): Promise<unknown[]> => {
    const page = await contentOfCall<ExportPage>({
      token,
      name: Tool.ExportRecords,
      args: { cursor, limit: EXPORT_PAGE_LIMIT },
      ports: e2ePorts,
    });
    const gathered = [...records, ...page.records];
    if (page.nextCursor === null) return gathered;
    return collect({ cursor: page.nextCursor, records: gathered });
  };
  return collect({ cursor: undefined, records: [] });
}

async function restoreInto({ token, exported }: { token: string; exported: unknown[] }): Promise<void> {
  const records = await restoreBatchesOf({
    records: exported.map((record) => restoreRecordSchema.parse(record)),
    digest: {
      digestOf: async ({ text }) => createHash('sha256').update(text).digest('hex'),
      digestOfBytes: async ({ bytes }) => createHash('sha256').update(bytes).digest('hex'),
    },
  });
  const lastIndex = records.length - 1;
  await records.reduce<Promise<void>>(async (previous, batch, index) => {
    await previous;
    await contentOfCall({
      token,
      name: Tool.RestoreRecords,
      args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch: index === lastIndex },
      ports: e2ePorts,
    });
  }, Promise.resolve());
}

async function connectionForBox({ page, box }: { page: SignedInBrowser['page']; box: { slug: string } }): Promise<Connection> {
  const connection = await connect({ page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({
    token: connection.accessToken,
    name: Tool.SetConnectionBoxes,
    args: { mode: ConnectionBoxMode.Selected, boxes: [box.slug] },
    ports: e2ePorts,
  });
  return connection;
}

async function readsOf({ token }: { token: string }): Promise<string> {
  const outcome = await contentOfCall<SearchOutcome>({
    token,
    name: Tool.Search,
    args: { terms: SEARCH_TERMS, limit: SEARCH_LIMIT },
    ports: e2ePorts,
  });
  return JSON.stringify(outcome).replace(TIMINGS_PATTERN, '').replace(SCORE_PATTERN, '"score":"#"').replace(IDENTIFIER_PATTERN, '"$1":"#"');
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
  ownerBrowser = await openBrowser();
  restoredBrowser = await openBrowser();
  await enrollPasskey({
    page: ownerBrowser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e cutover owner', ports: e2ePorts }),
  });
}, 300_000);

afterAll(async () => {
  await ownerBrowser?.browser.close();
  await restoredBrowser?.browser.close();
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('cutover on the real worker: migration, two connections, export v2 and restore', () => {
  it('each connection reads only its own box, and the restored owner reads the same', async () => {
    const owner = await connect({ page: ownerBrowser.page, role: AgentRole.Owner, ports: e2ePorts });
    const workConnection = await connectionForBox({ page: ownerBrowser.page, box: WORK });
    const legalConnection = await connectionForBox({ page: ownerBrowser.page, box: LEGAL });

    await contentOfCall({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: 'Work',
        model: 'e2e',
        text: WORK_TEXT,
        box: WORK.slug,
        domain: WORK.domain,
        sensitivity: WORK.sensitivity,
      },
      ports: e2ePorts,
    });
    await contentOfCall({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: 'Legal',
        model: 'e2e',
        text: LEGAL_TEXT,
        box: LEGAL.slug,
        domain: LEGAL.domain,
        sensitivity: LEGAL.sensitivity,
      },
      ports: e2ePorts,
    });

    const workReads = await readsOf({ token: workConnection.accessToken });
    const legalReads = await readsOf({ token: legalConnection.accessToken });
    expect(workReads).toContain(WORK_MARKER);
    expect(workReads).not.toContain(LEGAL_MARKER);
    expect(legalReads).toContain(LEGAL_MARKER);
    expect(legalReads).not.toContain(WORK_MARKER);

    const exported = await exportedRecordsOf({ token: owner.accessToken });
    await enrollPasskey({
      page: restoredBrowser.page,
      inviteAddress: await createInvite({ directory, label: 'e2e cutover restored', ports: e2ePorts }),
    });
    const restored = await connect({ page: restoredBrowser.page, role: AgentRole.Owner, ports: e2ePorts });
    await contentOfCall({
      token: restored.accessToken,
      name: Tool.SetConnectionBoxes,
      args: { mode: ConnectionBoxMode.All },
      ports: e2ePorts,
    });
    await restoreInto({ token: restored.accessToken, exported });

    const restoredWorkConnection = await connectionForBox({ page: restoredBrowser.page, box: WORK });
    const restoredLegalConnection = await connectionForBox({ page: restoredBrowser.page, box: LEGAL });
    expect(await readsOf({ token: restoredWorkConnection.accessToken })).toBe(workReads);
    expect(await readsOf({ token: restoredLegalConnection.accessToken })).toBe(legalReads);
  }, 600_000);
});
