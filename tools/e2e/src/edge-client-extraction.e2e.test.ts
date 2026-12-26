import { tmpdir } from 'node:os';
import {
  AgentRole,
  ChunkKind,
  ConnectionBoxMode,
  Domain,
  EdgeConfidence,
  EdgeJobState,
  ImportOutcome,
  MediaType,
  RelationKind,
  Sensitivity,
  Tool,
} from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { callTool, contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { ModelSchemaName, requestsNamedOf, startModelStub } from './model-stub';
import type { ModelStub } from './types/model-stub.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const FAKE_MODEL_KEY = 'e2e-fake-openrouter-key';
const IDLE_RUNNER_DAILY_CAP_USD = '0';
const CLIENT_MODEL = 'client-e2e';
const REGISTRY_SENTENCE_COUNT = 2_500;
const NOTE_TEXT = Array.from(
  { length: REGISTRY_SENTENCE_COUNT },
  (_, sentence) => `Registro ${sentence}: Helena é sócia da Brisa Tecnologia desde 2024. `,
).join('');
const WINDOW_SENTENCE_PATTERN = /Registro \d+: Helena é sócia da Brisa Tecnologia desde 2024\./;
const EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'sócia da Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Explicit,
};
const HOUSE = { slug: 'house', name: 'House', domain: Domain.Work, sensitivity: Sensitivity.Personal };

type ClaimedJob = { jobId: number; leaseId: string; windowCount: number };
type ClaimedWindow = { index: number; text: string };
type SubmitResult = { state: EdgeJobState; savedEdgeCount: number; rejections: unknown[] };

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;
let stub: ModelStub;

function onlyJobOf(claimed: ClaimedJob[]): ClaimedJob {
  const [job] = claimed;
  if (job === undefined) throw new Error('Expected one claimed edge job');
  return job;
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  stub = await startModelStub({ edges: [], kind: ChunkKind.Conversation });
  server = await startServer({
    directory,
    variables: {
      OPENROUTER_API_KEY: FAKE_MODEL_KEY,
      OPENROUTER_BASE_URL: stub.baseUrl,
      EDGE_DAILY_SPEND_CAP_USD: IDLE_RUNNER_DAILY_CAP_USD,
    },
    ai: AiMode.Local,
  });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e client extraction owner' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: HOUSE });
  const outcome = await contentOfCall<{ results: { outcome: string }[] }>({
    token: owner.accessToken,
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference: 'edge-client-note',
          originalDate: '2026-03-04',
          box: HOUSE.slug,
          sourceType: MediaType.Note,
          title: 'Nota',
          text: NOTE_TEXT,
          model: CLIENT_MODEL,
          media: [],
        },
      ],
    },
  });
  expect(outcome.results.map((result) => result.outcome)).toEqual([ImportOutcome.Created]);
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await stub?.stop();
  await server?.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('client edge extraction over MCP', () => {
  it('leases a multi-window job, reads each window, saves the middle window extraction once, and keeps the stubbed model out of it', async () => {
    const job = onlyJobOf(await contentOfCall<ClaimedJob[]>({ token: owner.accessToken, name: Tool.EdgeJobsClaim, args: { limit: 1 } }));
    expect(job.windowCount).toBeGreaterThan(2);
    const windows = await Promise.all(
      Array.from({ length: job.windowCount }, (_, index) =>
        contentOfCall<ClaimedWindow>({
          token: owner.accessToken,
          name: Tool.EdgeJobsWindow,
          args: { jobId: job.jobId, leaseId: job.leaseId, index },
        }),
      ),
    );
    const middle = windows[Math.floor(job.windowCount / 2)];
    if (middle === undefined) throw new Error('Expected the middle window');
    const match = WINDOW_SENTENCE_PATTERN.exec(middle.text);
    if (match === null) throw new Error('Expected a sentence in the middle window');
    const edge = { ...EDGE, evidence: match[0] };
    const submission = {
      jobId: job.jobId,
      leaseId: job.leaseId,
      model: CLIENT_MODEL,
      windows: windows.map(({ index }) => ({
        index,
        kind: ChunkKind.PersonalNote,
        edges: index === middle.index ? [edge] : [],
      })),
    };
    expect(await contentOfCall<SubmitResult>({ token: owner.accessToken, name: Tool.EdgeJobsSubmit, args: submission })).toEqual({
      state: EdgeJobState.Done,
      savedEdgeCount: 1,
      rejections: [],
    });
    const second = await callTool({ token: owner.accessToken, name: Tool.EdgeJobsSubmit, args: submission });
    expect(second.isError).toBe(true);
    expect(second.texts.join('\n')).toContain('not leased');
    expect(requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk })).toHaveLength(0);
  }, 120_000);
});
