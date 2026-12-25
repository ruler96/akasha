import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { callTool, contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { ModelSchemaName, requestsNamedOf, startModelStub, type ModelStub } from './model-stub';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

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
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;
let stub: ModelStub;

function onlyJobOf(claimed: ClaimedJob[]): ClaimedJob {
  const [job] = claimed;
  if (job === undefined) throw new Error('Expected one claimed edge job');
  return job;
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  stub = await startModelStub({ edges: [], kind: ChunkKind.Conversation });
  server = await startServer({
    directory,
    variables: {
      OPENROUTER_API_KEY: FAKE_MODEL_KEY,
      OPENROUTER_BASE_URL: stub.baseUrl,
      EDGE_DAILY_SPEND_CAP_USD: IDLE_RUNNER_DAILY_CAP_USD,
    },
    ai: AiMode.Local,
    ports: e2ePorts,
  });
  browser = await openBrowser();
  await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e client extraction owner', ports: e2ePorts }),
  });
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All }, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: HOUSE, ports: e2ePorts });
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
    ports: e2ePorts,
  });
  expect(outcome.results.map((result) => result.outcome)).toEqual([ImportOutcome.Created]);
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await stub?.stop();
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('client edge extraction over MCP', () => {
  it('leases a multi-window job, reads each window, saves the middle window extraction once, and keeps the stubbed model out of it', async () => {
    const job = onlyJobOf(
      await contentOfCall<ClaimedJob[]>({ token: owner.accessToken, name: Tool.EdgeJobsClaim, args: { limit: 1 }, ports: e2ePorts }),
    );
    expect(job.windowCount).toBeGreaterThan(2);
    const windows = await Promise.all(
      Array.from({ length: job.windowCount }, (_, index) =>
        contentOfCall<ClaimedWindow>({
          token: owner.accessToken,
          name: Tool.EdgeJobsWindow,
          args: { jobId: job.jobId, leaseId: job.leaseId, index },
          ports: e2ePorts,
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
    expect(
      await contentOfCall<SubmitResult>({ token: owner.accessToken, name: Tool.EdgeJobsSubmit, args: submission, ports: e2ePorts }),
    ).toEqual({
      state: EdgeJobState.Done,
      savedEdgeCount: 1,
      rejections: [],
    });
    const second = await callTool({ token: owner.accessToken, name: Tool.EdgeJobsSubmit, args: submission, ports: e2ePorts });
    expect(second.isError).toBe(true);
    expect(second.texts.join('\n')).toContain('not leased');
    expect(requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk })).toHaveLength(0);
  }, 120_000);
});
