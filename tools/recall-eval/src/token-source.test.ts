import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tool } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeMcp, FAKE_CLIENT_IDENTIFIER, FAKE_ORIGIN } from './fake-mcp';
import { createGateway } from './gateway';
import { fakeAnswerReader } from '../test/fakes/fake-answer-reader';
import { SOURCES } from './fixtures';
import { fileTokenSource, staticTokenSource } from './token-source';
import { recallOauthPortsOf } from './recall-wiring';

const PERMISSION_MASK = 0o777;
const PRIVATE_FILE_MODE = 0o600;
const { oauthClient } = recallOauthPortsOf();

let workspace: string;
let sessionPath: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'recall-eval-'));
  sessionPath = join(workspace, 'session.json');
  await writeFile(
    sessionPath,
    JSON.stringify({ access_token: 'old', refresh_token: 'refresh-0', clientId: FAKE_CLIENT_IDENTIFIER, extra: 'kept' }),
    { mode: 0o644 },
  );
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const fileSystem = nodeFileSystemOf();

describe('token sources', () => {
  it('rotates the refresh token into a private file and keeps the other fields', async () => {
    const fake = createFakeMcp({ sources: SOURCES });
    const source = fileTokenSource({
      fileSystem,
      path: sessionPath,
      origin: FAKE_ORIGIN,
      oauthClient,
      fetcher: fake.fetcher,
      clock: Date.now,
    });
    expect(await source.token()).toBe('access-1');
    const stored = JSON.parse(await readFile(sessionPath, 'utf8'));
    expect(stored).toEqual({ access_token: 'access-1', refresh_token: 'refresh-1', clientId: FAKE_CLIENT_IDENTIFIER, extra: 'kept' });
    expect((await stat(sessionPath)).mode & PERMISSION_MASK).toBe(PRIVATE_FILE_MODE);
  });

  it('refreshes once for concurrent callers and reuses a fresh token', async () => {
    const fake = createFakeMcp({ sources: SOURCES });
    const source = fileTokenSource({
      fileSystem,
      path: sessionPath,
      origin: FAKE_ORIGIN,
      oauthClient,
      fetcher: fake.fetcher,
      clock: Date.now,
    });
    const tokens = await Promise.all([source.token(), source.token(), source.token()]);
    expect(tokens).toEqual(['access-1', 'access-1', 'access-1']);
    await source.token();
    expect(fake.refreshes).toHaveLength(1);
  });

  it('renews again once the access token has expired', async () => {
    const fake = createFakeMcp({ sources: SOURCES });
    let now = 0;
    const source = fileTokenSource({
      fileSystem,
      path: sessionPath,
      origin: FAKE_ORIGIN,
      oauthClient,
      fetcher: fake.fetcher,
      clock: () => now,
    });
    await source.token();
    now += 3600 * 1000;
    expect(await source.token()).toBe('access-2');
    expect(JSON.parse(await readFile(sessionPath, 'utf8')).refresh_token).toBe('refresh-2');
  });

  it('retries a call once with a renewed token when the server answers 401', async () => {
    const fake = createFakeMcp({ sources: SOURCES });
    const gateway = createGateway({
      origin: FAKE_ORIGIN,
      tokenSource: fileTokenSource({
        fileSystem,
        path: sessionPath,
        origin: FAKE_ORIGIN,
        oauthClient,
        fetcher: fake.fetcher,
        clock: Date.now,
      }),
      fetcher: fake.fetcher,
      readAnswer: fakeAnswerReader,
    });
    await gateway.callTool({ tool: Tool.Search, args: { terms: ['mortgage'], limit: 5 } });
    fake.invalidateAccessToken();
    const reply = await gateway.callTool({ tool: Tool.Search, args: { terms: ['mortgage'], limit: 5 } });
    expect(reply.isError).toBe(false);
    expect(fake.refreshes).toHaveLength(2);
  });

  it('a static token cannot be renewed', async () => {
    await expect(staticTokenSource({ token: 'fixed' }).renew()).rejects.toThrow('rejected or has expired');
  });
});
