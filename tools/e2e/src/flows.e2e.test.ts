import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  ConnectionBoxMode,
  ConnectionBoxState,
  Domain,
  MediaType,
  Sensitivity,
  Tool,
  type SearchOutcome,
  type SourcePage,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approveInBrowser, enrollPasskey, openBrowser, pageTextOf, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { deleteKeychainItems, hasKeychainItem, loginWithCli, newKeychainService, runCli } from './cli';
import { createInvite } from './invite';
import { callTool, contentOfCall } from './mcp-client';
import { connect, refresh, type Connection } from './oauth';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const HINT_KEY = 'connection_setup_needed';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const CAREER_TEXT = 'Roadmap memo\nPending: send the synthetic roadmap to Marta';
const LONG_SOURCE_CONTROL_CHARACTERS = 155_000;
const LONG_SOURCE_TEXT = `Contrato longo${'\u0001'.repeat(LONG_SOURCE_CONTROL_CHARACTERS)}`;
const CLIENT_TEXT = 'Kickoff memo\nPending: renew the synthetic alpha contract';

type Setup = { state: ConnectionBoxState; boxes: { slug: string }[]; selection: { mode: ConnectionBoxMode; boxes: string[] } | null };
type ApprovalRequired = { state: string; approval_url: string; boxes_needing_approval: string[] };
type Remembered = { sourceId: string };

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;
let careerSourceId: string;
let clientSourceId: string;
let keychainService: string;

function slugsOf({ boxes }: { boxes: { slug: string }[] }): string[] {
  return boxes.map((box) => box.slug).sort();
}

function visibleSlugs({ connection }: { connection: Connection }): Promise<string[]> {
  return contentOfCall<{ slug: string }[]>({ token: connection.accessToken, name: Tool.ListBoxes, args: {}, ports: e2ePorts }).then(
    (boxes) => slugsOf({ boxes }),
  );
}

function setupOf({ connection }: { connection: Connection }): Promise<Setup> {
  return contentOfCall<Setup>({ token: connection.accessToken, name: Tool.ConnectionSetup, args: {}, ports: e2ePorts });
}

function selectBoxes({
  connection,
  mode,
  boxes,
}: {
  connection: Connection;
  mode: ConnectionBoxMode;
  boxes?: string[];
}): Promise<ApprovalRequired> {
  return contentOfCall<ApprovalRequired>({
    token: connection.accessToken,
    name: Tool.SetConnectionBoxes,
    args: { mode, boxes },
    ports: e2ePorts,
  });
}

async function remember({ box, title, text }: { box: typeof CAREER; title: string; text: string }): Promise<string> {
  const stored = await contentOfCall<Remembered>({
    token: owner.accessToken,
    name: Tool.Remember,
    args: { sourceType: MediaType.Note, title, model: 'e2e', text, box: box.slug, domain: box.domain, sensitivity: box.sensitivity },
    ports: e2ePorts,
  });
  return stored.sourceId;
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  keychainService = newKeychainService({ ports: e2ePorts });
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
  browser = await openBrowser();
});

afterAll(async () => {
  deleteKeychainItems({ keychainService });
  await browser.browser.close();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('invite, passkey and OAuth for an MCP client', () => {
  it('enrolls the owner passkey from an invite and issues a token through dynamic registration, PKCE and the passkey', async () => {
    const mcpAddress = await enrollPasskey({
      page: browser.page,
      inviteAddress: await createInvite({ directory, label: 'e2e owner', ports: e2ePorts }),
    });
    expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
    owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
    const status = await contentOfCall<{ role: string }>({ token: owner.accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
    expect(status.role).toBe(AgentRole.Owner);
  });
});

describe('the box question of a fresh connection', () => {
  it('carries the setup hint until the connection answers, and keeps it answered after a refresh', async () => {
    const unanswered = await callTool({ token: owner.accessToken, name: Tool.ListBoxes, args: {}, ports: e2ePorts });
    expect(unanswered.texts).toHaveLength(2);
    expect(unanswered.texts[1]).toContain(HINT_KEY);
    const setup = await setupOf({ connection: owner });
    expect(setup.state).toBe(ConnectionBoxState.Unanswered);
    expect(setup.selection).toBeNull();
    const requested = await selectBoxes({ connection: owner, mode: ConnectionBoxMode.All });
    expect(requested.state).toBe('approval_required');
    await approveInBrowser({ page: browser.page, approvalAddress: requested.approval_url });
    const answered = await callTool({ token: owner.accessToken, name: Tool.ListBoxes, args: {}, ports: e2ePorts });
    expect(answered.texts).toHaveLength(1);
    expect((await setupOf({ connection: owner })).state).toBe(ConnectionBoxState.All);
    owner = await refresh({ connection: owner, ports: e2ePorts });
    const refreshed = await callTool({ token: owner.accessToken, name: Tool.ListBoxes, args: {}, ports: e2ePorts });
    expect(JSON.stringify(refreshed)).not.toContain(HINT_KEY);
    expect((await setupOf({ connection: owner })).state).toBe(ConnectionBoxState.All);
  });
});

describe('seed of synthetic data across a restricted box', () => {
  it('seeds a plain box and a restricted box', async () => {
    await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER, ports: e2ePorts });
    await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CLIENT, ports: e2ePorts });
    careerSourceId = await remember({ box: CAREER, title: 'Career memo', text: CAREER_TEXT });
    clientSourceId = await remember({ box: CLIENT, title: 'Client memo', text: CLIENT_TEXT });
    expect(await visibleSlugs({ connection: owner })).toContain(CLIENT.slug);
  });
});

describe('a connection that selects boxes and widens with the passkey', () => {
  it('stores a selection at once, asks for approval of a restricted box and shows it after the passkey approves', async () => {
    const limited = await connect({ page: browser.page, role: AgentRole.Legal, ports: e2ePorts });
    expect(JSON.stringify(await callTool({ token: limited.accessToken, name: Tool.ListBoxes, args: {}, ports: e2ePorts }))).toContain(
      HINT_KEY,
    );
    const choices = slugsOf({ boxes: (await setupOf({ connection: limited })).boxes });
    expect(choices).toContain(CAREER.slug);
    expect(choices).not.toContain(CLIENT.slug);
    expect(await selectBoxes({ connection: limited, mode: ConnectionBoxMode.Selected, boxes: [CAREER.slug] })).toEqual({
      state: ConnectionBoxState.Selected,
      boxes: [CAREER.slug],
    });
    expect(await visibleSlugs({ connection: limited })).toEqual([CAREER.slug]);
    const requested = await selectBoxes({ connection: limited, mode: ConnectionBoxMode.Selected, boxes: [CAREER.slug, CLIENT.slug] });
    expect(requested.state).toBe('approval_required');
    expect(requested.boxes_needing_approval).toEqual([CLIENT.slug]);
    expect(await visibleSlugs({ connection: limited })).toEqual([CAREER.slug]);
    const requestText = await approveInBrowser({ page: browser.page, approvalAddress: requested.approval_url });
    expect(requestText).toContain(AgentRole.Legal);
    expect(requestText).toContain(CLIENT.slug);
    expect(await visibleSlugs({ connection: limited })).toEqual([CAREER.slug, CLIENT.slug]);
    const page = await contentOfCall<SourcePage>({
      token: limited.accessToken,
      name: Tool.ReadSource,
      args: { sourceId: clientSourceId },
      ports: e2ePorts,
    });
    expect(page.text).toBe(CLIENT_TEXT);
  });

  it('tells the owner that widening to all reaches restricted boxes and the owner tools', async () => {
    const narrowed = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
    await selectBoxes({ connection: narrowed, mode: ConnectionBoxMode.Selected, boxes: [CAREER.slug] });
    expect(await visibleSlugs({ connection: narrowed })).toEqual([CAREER.slug]);
    const requested = await selectBoxes({ connection: narrowed, mode: ConnectionBoxMode.All });
    expect(requested.state).toBe('approval_required');
    const requestText = await approveInBrowser({ page: browser.page, approvalAddress: requested.approval_url });
    expect(requestText).toContain('including restricted boxes');
    expect(requestText).toContain('owner tools');
    expect((await setupOf({ connection: narrowed })).state).toBe(ConnectionBoxState.All);
    expect(await visibleSlugs({ connection: narrowed })).toContain(CLIENT.slug);
  });
});

describe('reading across a restricted box', () => {
  it('reads and searches the restricted box as owner all, grouped by source', async () => {
    const outcome = await contentOfCall<SearchOutcome>({
      token: owner.accessToken,
      name: Tool.Search,
      args: { terms: ['kickoff'] },
      ports: e2ePorts,
    });
    const source = outcome.sources.find((candidate) => candidate.sourceId === clientSourceId);
    if (source === undefined) throw new Error('The restricted source is missing from the search');
    expect(source).toMatchObject({ title: 'Client memo', box: CLIENT.slug });
    expect(source.hits.map((hit) => hit.position)).toEqual([0]);
    const page = await contentOfCall<SourcePage>({
      token: owner.accessToken,
      name: Tool.ReadSource,
      args: { sourceId: clientSourceId, offset: 0, limit: 7 },
      ports: e2ePorts,
    });
    expect(page).toMatchObject({ text: 'Kickoff', nextOffset: 7, box: CLIENT.slug });
  });

  it('hides the restricted box from a limited role in search, read_source and the box list', async () => {
    const limited = await connect({ page: browser.page, role: AgentRole.Legal, ports: e2ePorts });
    await selectBoxes({ connection: limited, mode: ConnectionBoxMode.All });
    expect(await visibleSlugs({ connection: limited })).not.toContain(CLIENT.slug);
    const search = await callTool({
      token: limited.accessToken,
      name: Tool.Search,
      args: { terms: ['kickoff', 'alpha'] },
      ports: e2ePorts,
    });
    expect(JSON.stringify(search)).not.toContain(CLIENT.slug);
    expect(JSON.stringify(search)).not.toContain('Kickoff');
    const hidden = await callTool({
      token: limited.accessToken,
      name: Tool.ReadSource,
      args: { sourceId: clientSourceId },
      ports: e2ePorts,
    });
    const missing = await callTool({
      token: limited.accessToken,
      name: Tool.ReadSource,
      args: { sourceId: 'source-unknown' },
      ports: e2ePorts,
    });
    expect(hidden).toEqual(missing);
    expect(hidden.isError).toBe(true);
    const visible = await contentOfCall<SourcePage>({
      token: limited.accessToken,
      name: Tool.ReadSource,
      args: { sourceId: careerSourceId },
      ports: e2ePorts,
    });
    expect(visible.text).toBe(CAREER_TEXT);
  });
});

describe.runIf(process.platform === 'darwin')('the akasha command line', () => {
  it('signs in through the browser with the passkey, keeps the refresh token in a test Keychain service, then whoami, export and logout', async () => {
    const login = await loginWithCli({ page: browser.page, keychainService, role: AgentRole.Owner, ports: e2ePorts });
    expect(login.status, login.output).toBe(0);
    expect(hasKeychainItem({ keychainService })).toBe(true);
    const whoami = runCli({ args: ['whoami'], keychainService, ports: e2ePorts });
    expect(whoami.status, whoami.output).toBe(0);
    expect(whoami.output).toContain(`role: ${AgentRole.Owner}`);
    const longSourceId = await remember({
      box: { ...CAREER, slug: 'work-secret', sensitivity: Sensitivity.Secret },
      title: 'Contrato longo',
      text: LONG_SOURCE_TEXT,
    });
    const exportDirectory = join(directory, 'export');
    const exported = runCli({ args: ['export', '--out', exportDirectory], keychainService, ports: e2ePorts });
    expect(exported.status, exported.output).toBe(0);
    await access(join(exportDirectory, 'manifest.json'));
    const exportedLines = (await readFile(join(exportDirectory, 'records.jsonl'), 'utf8')).trim().split('\n');
    expect(exportedLines.join('\n')).toContain('synthetic alpha contract');
    const longSource = exportedLines
      .map((line) => JSON.parse(line) as { record: string; id: string; text?: string })
      .find((record) => record.record === 'source' && record.id === longSourceId);
    expect(longSource?.text).toBe(LONG_SOURCE_TEXT);
    const logout = runCli({ args: ['logout'], keychainService, ports: e2ePorts });
    expect(logout.status, logout.output).toBe(0);
    expect(hasKeychainItem({ keychainService })).toBe(false);
    expect(runCli({ args: ['whoami'], keychainService, ports: e2ePorts }).output).toContain('akasha login');
  });
});
