import { tmpdir } from 'node:os';
import {
  AgentRole,
  ChunkKind,
  EdgeConfidence,
  ConnectionBoxMode,
  Domain,
  KindVisibility,
  MediaType,
  RelationKind,
  Sensitivity,
  Tool,
} from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { startModelStub } from './model-stub';
import type { ModelStub } from './types/model-stub.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const FAKE_MODEL_KEY = 'e2e-openrouter-key';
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
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};

type Remembered = { sourceId: string; alreadyRegistered: boolean };
type BriefOutcome = { pending: { proposedRelationships: number } };
type BacklogOutcome = { byJudgedKind: Record<ChunkKind, Record<KindVisibility, number>> };
type ExportPage = { records: unknown[]; nextCursor: string | null };

let directory: string;
let server: RunningServerHandle;
let stub: ModelStub;
let browser: SignedInBrowser;
let owner: Connection;

async function exportedRecordsOf(): Promise<unknown[]> {
  const collect = async ({ cursor, records }: { cursor: string | null; records: unknown[] }): Promise<unknown[]> => {
    const page = await contentOfCall<ExportPage>({
      token: owner.accessToken,
      name: Tool.ExportRecords,
      args: cursor === null ? {} : { cursor },
    });
    const gathered = [...records, ...page.records];
    if (page.nextCursor === null) return gathered;
    return collect({ cursor: page.nextCursor, records: gathered });
  };
  return collect({ cursor: null, records: [] });
}

async function exportedRecordsReferencing({ sourceId }: { sourceId: string }): Promise<number> {
  const records = await exportedRecordsOf();
  return records.filter((record) => JSON.stringify(record).includes(sourceId)).length;
}

async function visibleConversationsOf(): Promise<number> {
  const backlog = await contentOfCall<BacklogOutcome>({ token: owner.accessToken, name: Tool.EdgeExtractionBacklog, args: { limit: 1 } });
  return backlog.byJudgedKind[ChunkKind.Conversation][KindVisibility.Visible];
}

async function proposedRelationshipsOf(): Promise<number> {
  const brief = await contentOfCall<BriefOutcome>({ token: owner.accessToken, name: Tool.Brief, args: {} });
  return brief.pending.proposedRelationships;
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  stub = await startModelStub({ edges: [COLLEAGUES_EDGE], kind: ChunkKind.Conversation });
  server = await startServer({
    directory,
    variables: { OPENROUTER_API_KEY: FAKE_MODEL_KEY, OPENROUTER_BASE_URL: stub.baseUrl },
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
  await fileSystem.removeTree({ path: directory });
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
    expect(await exportedRecordsReferencing({ sourceId: remembered.sourceId })).toBeGreaterThan(0);
    expect(await visibleConversationsOf()).toBe(1);

    await contentOfCall({ token: owner.accessToken, name: Tool.Forget, args: { sourceId: remembered.sourceId } });

    expect(await exportedRecordsReferencing({ sourceId: remembered.sourceId })).toBe(0);
    expect(await visibleConversationsOf()).toBe(0);
  });
});
