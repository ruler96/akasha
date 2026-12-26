import { tmpdir } from 'node:os';
import { AgentRole, ConnectionBoxMode, Divergence, Domain, MediaType, Sensitivity, Tool } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_TEXT = 'Roadmap memo\nPending: send the synthetic roadmap to Marta';
const VERIFY_BATCH = { maxSources: 5 };

type Remembered = { sourceId: string; divergences: string[] };
type VerifyOutcome = { verified: number; unavailable: number };

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e verifier' }) });
  expect(mcpAddress).toBeTruthy();
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('Jev verification with no key configured', () => {
  it('stores a remembered source unverified with the verifier-unavailable flag', async () => {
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
    expect(stored.sourceId).toBeTruthy();
    expect(stored.divergences).toContain(Divergence.VerifierUnavailable);
  });

  it('verifies nothing in verify_sources and keeps every source unverified', async () => {
    const outcome = await contentOfCall<VerifyOutcome>({ token: owner.accessToken, name: Tool.VerifySources, args: VERIFY_BATCH });
    expect(outcome.verified).toBe(0);
    expect(outcome.unavailable).toBeGreaterThanOrEqual(1);
  });
});
