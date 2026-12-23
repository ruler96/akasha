import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, ChunkKind, ConnectionBoxMode, Domain, MediaType, RelationKind, Sensitivity, Tool } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { startOpenRouterStub, type OpenRouterStub } from './openrouter-stub';
import { AiMode, directoryRowsOf, migrateDatabase, startServer, type RunningServer } from './server';

const FAKE_OPENROUTER_KEY = 'e2e-openrouter-key';
const POLL_TIMEOUT_MILLISECONDS = 120 * 1000;
const POLL_INTERVAL_MILLISECONDS = 2 * 1000;
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const COLLEAGUES_TEXT = 'Marta trabalha com João na empresa Atlas desde 2024, e os dois coordenam a equipe de produto da casa.';
const COLLEAGUES_EDGE = {
  from: 'Marta',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'João',
  evidence: 'Marta trabalha com João',
};
const SOURCE_TABLES = ['edge_chunk_judgments', 'edge_origins', 'edges', 'edge_jobs', 'sources'];

type Remembered = { sourceId: string; alreadyRegistered: boolean };
type BriefOutcome = { pending: { proposedRelationships: number } };
type CountRow = { total: number };

let directory: string;
let server: RunningServer;
let stub: OpenRouterStub;
let browser: SignedInBrowser;
let owner: Connection;

function rowCountsOf({ sourceId }: { sourceId: string }): Record<string, number> {
  return Object.fromEntries(
    SOURCE_TABLES.map((table) => {
      const [row] = directoryRowsOf<CountRow>({
        directory,
        sql: `SELECT COUNT(*) AS total FROM ${table} WHERE ${table === 'sources' ? 'id' : 'source_id'} = '${sourceId}'`,
      });
      if (row === undefined) throw new Error(`No count for ${table}`);
      return [table, row.total];
    }),
  );
}

async function proposedRelationshipsOf(): Promise<number> {
  const brief = await contentOfCall<BriefOutcome>({ token: owner.accessToken, name: Tool.Brief, args: {} });
  return brief.pending.proposedRelationships;
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory });
  stub = await startOpenRouterStub({ edges: [COLLEAGUES_EDGE], kind: ChunkKind.Conversation });
  server = await startServer({
    directory,
    variables: { OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY, OPENROUTER_BASE_URL: stub.baseUrl },
    ai: AiMode.Local,
  });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e forget owner' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await stub?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('forgetting a source after its chunks were judged and extracted', () => {
  it('leaves no row of the source in any table', async () => {
    const remembered = await contentOfCall<Remembered>({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: 'Conversa de carreira',
        model: 'e2e',
        text: COLLEAGUES_TEXT,
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
    });
    await vi.waitFor(
      async () => {
        expect(await proposedRelationshipsOf()).toBe(1);
      },
      { timeout: POLL_TIMEOUT_MILLISECONDS, interval: POLL_INTERVAL_MILLISECONDS },
    );
    expect(rowCountsOf({ sourceId: remembered.sourceId })).toEqual({
      edge_chunk_judgments: 1,
      edge_origins: 1,
      edges: 1,
      edge_jobs: 1,
      sources: 1,
    });

    await contentOfCall({ token: owner.accessToken, name: Tool.Forget, args: { sourceId: remembered.sourceId } });

    expect(rowCountsOf({ sourceId: remembered.sourceId })).toEqual({
      edge_chunk_judgments: 0,
      edge_origins: 0,
      edges: 0,
      edge_jobs: 0,
      sources: 0,
    });
  });
});
