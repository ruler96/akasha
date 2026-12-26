import { tmpdir } from 'node:os';
import {
  EdgeConfidence,
  AgentRole,
  ChunkKind,
  ConnectionBoxMode,
  Domain,
  FactStatus,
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
import { ModelSchemaName, requestsNamedOf, startModelStub } from './model-stub';
import type { ModelStub } from './types/model-stub.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const FAKE_MODEL_KEY = 'e2e-openrouter-key';
const POLL_TIMEOUT_MILLISECONDS = 120 * 1000;
const POLL_INTERVAL_MILLISECONDS = 2 * 1000;
const FIRST_EDGE_ID = 1;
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
const NO_KINDS: ChunkKind[] = [];
const IGNORED_CONVERSATIONS: ChunkKind[] = [ChunkKind.Conversation];

type Neighbor = { relation: string; other: string };
type NeighborsOutcome = { neighbors: Neighbor[] };
type PersonOutcome = { relationships: Neighbor[] };
type PathOutcome = { found: boolean };
type TimelineOutcome = { relationships: Neighbor[] };
type BriefOutcome = { pending: { proposedRelationships: number } };
type JudgedKinds = Record<ChunkKind, Record<KindVisibility, number>>;
type BacklogOutcome = { byJudgedKind: JudgedKinds };

let directory: string;
let server: RunningServerHandle;
let stub: ModelStub;
let browser: SignedInBrowser;
let owner: Connection;

async function setIgnoredKinds({ kinds }: { kinds: ChunkKind[] }): Promise<void> {
  await contentOfCall({ token: owner.accessToken, name: Tool.SetIgnoredChunkKinds, args: { kinds } });
}

async function neighborsOf({ entity }: { entity: string }): Promise<Neighbor[]> {
  const outcome = await contentOfCall<NeighborsOutcome>({
    token: owner.accessToken,
    name: Tool.Neighbors,
    args: { box: CAREER.slug, entity },
  });
  return outcome.neighbors.map(({ relation, other }) => ({ relation, other }));
}

async function personOf({ name }: { name: string }): Promise<Neighbor[]> {
  const outcome = await contentOfCall<PersonOutcome>({ token: owner.accessToken, name: Tool.Person, args: { name } });
  return outcome.relationships.map(({ relation, other }) => ({ relation, other }));
}

async function pathFoundOf({ from, to }: { from: string; to: string }): Promise<boolean> {
  const outcome = await contentOfCall<PathOutcome>({
    token: owner.accessToken,
    name: Tool.Path,
    args: { box: CAREER.slug, from, to },
  });
  return outcome.found;
}

async function timelineOf({ entity, other }: { entity: string; other: string }): Promise<Neighbor[]> {
  const outcome = await contentOfCall<TimelineOutcome>({
    token: owner.accessToken,
    name: Tool.RelationshipTimeline,
    args: { box: CAREER.slug, entity, other },
  });
  return outcome.relationships.map(({ relation, other: target }) => ({ relation, other: target }));
}

async function proposedRelationshipsOf(): Promise<number> {
  const brief = await contentOfCall<BriefOutcome>({ token: owner.accessToken, name: Tool.Brief, args: {} });
  return brief.pending.proposedRelationships;
}

async function judgedKindCountOf({ kind, visibility }: { kind: ChunkKind; visibility: KindVisibility }): Promise<number> {
  const outcome = await contentOfCall<BacklogOutcome>({ token: owner.accessToken, name: Tool.EdgeExtractionBacklog, args: { limit: 1 } });
  return outcome.byJudgedKind[kind][visibility];
}

function extractorCallsOf(): number {
  return requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk }).length;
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
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e chunk owner' }) });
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

describe('ignoring a chunk kind hides its edges from every read, with no extractor call', () => {
  it('extracts the remembered conversation once and shows the accepted relationship', async () => {
    await contentOfCall({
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
    await contentOfCall({
      token: owner.accessToken,
      name: Tool.ReviewRelationship,
      args: { edgeId: FIRST_EDGE_ID, verdict: FactStatus.Accepted },
    });
    expect(extractorCallsOf()).toBe(1);
    expect(await judgedKindCountOf({ kind: ChunkKind.Conversation, visibility: KindVisibility.Visible })).toBe(1);
    expect(await neighborsOf({ entity: 'Marta' })).toEqual([{ relation: RelationKind.WorksWith, other: 'João' }]);
    expect(await personOf({ name: 'Marta' })).toEqual([{ relation: RelationKind.WorksWith, other: 'João' }]);
    expect(await pathFoundOf({ from: 'Marta', to: 'João' })).toBe(true);
    expect(await timelineOf({ entity: 'Marta', other: 'João' })).toHaveLength(1);
  });

  it('hides the edge once its kind is ignored, without calling the extractor', async () => {
    await setIgnoredKinds({ kinds: IGNORED_CONVERSATIONS });
    expect(await neighborsOf({ entity: 'Marta' })).toEqual([]);
    expect(await personOf({ name: 'Marta' })).toEqual([]);
    expect(await pathFoundOf({ from: 'Marta', to: 'João' })).toBe(false);
    expect(await timelineOf({ entity: 'Marta', other: 'João' })).toEqual([]);
    expect(await proposedRelationshipsOf()).toBe(0);
    expect(await judgedKindCountOf({ kind: ChunkKind.Conversation, visibility: KindVisibility.Ignored })).toBe(1);
    expect(await judgedKindCountOf({ kind: ChunkKind.Conversation, visibility: KindVisibility.Visible })).toBe(0);
    expect(extractorCallsOf()).toBe(1);
  });

  it('shows the edge again when the kind is un-ignored, without calling the extractor', async () => {
    await setIgnoredKinds({ kinds: NO_KINDS });
    expect(await judgedKindCountOf({ kind: ChunkKind.Conversation, visibility: KindVisibility.Visible })).toBe(1);
    expect(await judgedKindCountOf({ kind: ChunkKind.Conversation, visibility: KindVisibility.Ignored })).toBe(0);
    expect(await neighborsOf({ entity: 'Marta' })).toEqual([{ relation: RelationKind.WorksWith, other: 'João' }]);
    expect(await personOf({ name: 'Marta' })).toEqual([{ relation: RelationKind.WorksWith, other: 'João' }]);
    expect(await pathFoundOf({ from: 'Marta', to: 'João' })).toBe(true);
    expect(await timelineOf({ entity: 'Marta', other: 'João' })).toHaveLength(1);
    expect(extractorCallsOf()).toBe(1);
  });
});
