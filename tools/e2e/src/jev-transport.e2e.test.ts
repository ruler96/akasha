import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, ConnectionBoxMode, Divergence, Domain, MediaType, Sensitivity, Tool } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { startJevStub, type JevStub } from './jev-stub';
import { migrateDatabase, startServer, type RunningServer } from './server';

const STUB_KEY = 'e2e-stub-key';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_TEXT = 'Roadmap memo\nPending: send the synthetic roadmap to Marta';
const VERIFY_BATCH = { maxSources: 5 };

type Remembered = { sourceId: string; divergences: string[] };
type VerifyOutcome = { verified: number; unavailable: number };

let directory: string;
let server: RunningServer;
let stub: JevStub;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  stub = await startJevStub();
  migrateDatabase({ directory });
  server = await startServer({ directory, variables: { TYPESAFE_API_KEY: STUB_KEY, JEV_SYSTEM_ONE_URL: stub.url } });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e jev transport' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await stub.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('Jev through the injected transport pointed at a local stub', () => {
  it('sends the verification to the stub with the configured key and stores it verified', async () => {
    const stored = await contentOfCall<Remembered>({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: 'Career memo',
        model: 'e2e',
        text: MEMO_TEXT,
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
    });
    expect(stored.divergences).not.toContain(Divergence.VerifierUnavailable);
    expect(stub.requests.length).toBeGreaterThanOrEqual(1);
    expect(stub.requests[0]?.authorization).toBe(`Bearer ${STUB_KEY}`);
  });

  it('verifies the stored source through the stub', async () => {
    const outcome = await contentOfCall<VerifyOutcome>({ token: owner.accessToken, name: Tool.VerifySources, args: VERIFY_BATCH });
    expect(outcome.verified).toBeGreaterThanOrEqual(1);
    expect(outcome.unavailable).toBe(0);
  });
});
