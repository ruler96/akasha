import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, Domain, Sensitivity, Tool, type SearchOutcome } from '@akasha/core';
import type { BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addVirtualAuthenticator, enrollPasskey, sharePasskeysWith, signInWithRole, type VirtualAuthenticator } from './browser';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { buildExtension, extensionIdentityOf, openExtensionBrowser, popupAddressOf, redirectAddressOf } from './extension';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const SELECTED_TEXT = 'Synthetic roadmap review moved to Friday';
const SELECTED_WORDS = ['roadmap', 'Friday'];
const SOURCE_TITLE = 'Selection from the browser';
const AUTHORIZE_PATH = '/authorize';
const CLAUDE_REDIRECT_ADDRESSES = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const TRUSTED_REDIRECT_URIS = 'TRUSTED_REDIRECT_URIS';
const TRUSTED_EXTENSION_IDS = 'TRUSTED_EXTENSION_IDS';
const SIGN_IN_BUTTON = 'Sign in';
const BOX_SELECT = '#box';
const EXTENSION_PROFILE_DIRECTORY = 'profile';
const REMEMBER_MESSAGE_KIND = 'remember';
const CONTEXT_NOT_STARTED_MESSAGE = 'the browser context was not started: beforeAll failed';

function startedContextOf(browserContext: BrowserContext | undefined): BrowserContext {
  if (!browserContext) {
    throw new Error(CONTEXT_NOT_STARTED_MESSAGE);
  }
  return browserContext;
}

let directory: string;
let server: RunningServer | undefined;
let context: BrowserContext | undefined;
let popup: Page;
let owner: Connection;
let extensionIdentifier: string;
let enrollment: VirtualAuthenticator;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  const identity = extensionIdentityOf();
  extensionIdentifier = identity.identifier;
  const extensionDirectory = buildExtension({ directory, publicKey: identity.publicKey, akashaOrigin: SERVER_ORIGIN });
  migrateDatabase({ directory });
  server = await startServer({
    directory,
    variables: {
      [TRUSTED_REDIRECT_URIS]: [...CLAUDE_REDIRECT_ADDRESSES, redirectAddressOf({ identifier: identity.identifier })].join(','),
      [TRUSTED_EXTENSION_IDS]: identity.identifier,
    },
    ai: AiMode.Local,
  });
  context = await openExtensionBrowser({ extensionDirectory, profileDirectory: join(directory, EXTENSION_PROFILE_DIRECTORY) });
  const enrollmentPage = await context.newPage();
  enrollment = await addVirtualAuthenticator({ page: enrollmentPage });
  await enrollPasskey({ page: enrollmentPage, inviteAddress: await createInvite({ directory, label: 'e2e extension owner' }) });
  owner = await connect({ page: enrollmentPage, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
  popup = await context.newPage();
  await popup.goto(popupAddressOf({ identifier: extensionIdentifier }));
});

afterAll(async () => {
  await context?.close();
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('the Chrome extension', () => {
  it('remembers the selected text in the box the owner picked, and the text is searchable', async () => {
    const browser = startedContextOf(context);
    const authorizationPage = browser.waitForEvent('page', {
      predicate: (candidate) => candidate.url().startsWith(`${SERVER_ORIGIN}${AUTHORIZE_PATH}`),
    });
    await popup.getByRole('button', { name: SIGN_IN_BUTTON }).click();
    const authorization = await authorizationPage;
    await sharePasskeysWith({ from: enrollment, page: authorization });
    await signInWithRole({ page: authorization, authorizationAddress: authorization.url(), role: AgentRole.Owner });
    await popup.locator(`${BOX_SELECT} option[value="${CAREER.slug}"]`).waitFor({ state: 'attached' });
    await popup.locator(BOX_SELECT).selectOption(CAREER.slug);

    const source = await browser.newPage();
    await source.setContent(`<p>${SELECTED_TEXT}</p>`);
    await source.locator('p').selectText();
    const selection = await source.evaluate(() => window.getSelection()?.toString());

    const response = await popup.evaluate(
      `chrome.runtime.sendMessage(${JSON.stringify({ kind: REMEMBER_MESSAGE_KIND, text: selection, pageAddress: source.url() })})`,
    );
    expect(response).toEqual({ ok: true });

    const outcome = await contentOfCall<SearchOutcome>({ token: owner.accessToken, name: Tool.Search, args: { terms: SELECTED_WORDS } });
    const found = outcome.sources.find((candidate) => candidate.title === SOURCE_TITLE);
    expect(found).toMatchObject({ box: CAREER.slug });
  });
});
