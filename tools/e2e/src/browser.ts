import { chromium, type Browser, type CDPSession, type Page } from 'playwright-core';
import { BROWSER_CHANNEL, PASSKEY_HOLDER_NAME } from './constants';

const VIRTUAL_AUTHENTICATOR_OPTIONS = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
} as const;
const VISIBLE_TIMEOUT_MILLISECONDS = 30 * 1000;
const CREATE_PASSKEY_BUTTON = 'Create passkey';
const APPROVE_BUTTON = 'Approve with your passkey';
const CLIENT_ADDRESS_HEADER = 'cf-connecting-ip';
const CLIENT_ADDRESS_PREFIX = '127.1.0.';
const FIRST_CLIENT_ADDRESS_SUFFIX = 1;

let nextClientAddressSuffix = FIRST_CLIENT_ADDRESS_SUFFIX;

export type SignedInBrowser = { browser: Browser; page: Page };

export async function openBrowser(): Promise<SignedInBrowser> {
  const browser = await chromium.launch({ channel: BROWSER_CHANNEL, headless: true });
  const page = await (await browser.newContext()).newPage();
  await addVirtualAuthenticator({ page });
  return { browser, page };
}

export type VirtualAuthenticator = { session: CDPSession; authenticatorId: string };

export async function addVirtualAuthenticator({ page }: { page: Page }): Promise<VirtualAuthenticator> {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', { options: VIRTUAL_AUTHENTICATOR_OPTIONS });
  return { session, authenticatorId };
}

export async function sharePasskeysWith({ from, page }: { from: VirtualAuthenticator; page: Page }): Promise<VirtualAuthenticator> {
  const { credentials } = await from.session.send('WebAuthn.getCredentials', { authenticatorId: from.authenticatorId });
  const target = await addVirtualAuthenticator({ page });
  await Promise.all(
    credentials.map((credential) => target.session.send('WebAuthn.addCredential', { authenticatorId: target.authenticatorId, credential })),
  );
  return target;
}

async function useFreshClientAddress({ page }: { page: Page }): Promise<void> {
  const address = `${CLIENT_ADDRESS_PREFIX}${nextClientAddressSuffix}`;
  nextClientAddressSuffix += 1;
  await page.context().setExtraHTTPHeaders({ [CLIENT_ADDRESS_HEADER]: address });
}

export async function enrollPasskey({ page, inviteAddress }: { page: Page; inviteAddress: string }): Promise<string> {
  await useFreshClientAddress({ page });
  await page.goto(inviteAddress);
  await page.getByLabel('Your name').fill(PASSKEY_HOLDER_NAME);
  await page.getByRole('button', { name: CREATE_PASSKEY_BUTTON }).click();
  await page.locator('#done').waitFor({ state: 'visible', timeout: VISIBLE_TIMEOUT_MILLISECONDS });
  return page.locator('#mcp-url').innerText();
}

export async function pageTextOf({ page }: { page: Page }): Promise<string> {
  return page.locator('body').innerText();
}

export async function approveInBrowser({ page, approvalAddress }: { page: Page; approvalAddress: string }): Promise<string> {
  await useFreshClientAddress({ page });
  await page.goto(approvalAddress);
  const requestText = await pageTextOf({ page });
  await page.getByRole('button', { name: APPROVE_BUTTON }).click();
  await page.locator('#done').waitFor({ state: 'visible', timeout: VISIBLE_TIMEOUT_MILLISECONDS });
  return requestText;
}

export async function signInWithRole({
  page,
  authorizationAddress,
  role,
}: {
  page: Page;
  authorizationAddress: string;
  role: string;
}): Promise<void> {
  await useFreshClientAddress({ page });
  await page.goto(authorizationAddress);
  await page.locator('#role').selectOption(role);
  const hostConfirmation = page.locator('#confirmedHost');
  if ((await hostConfirmation.count()) > 0) await hostConfirmation.fill(await page.locator('.redirect-host').innerText());
  await page.locator('#passkey-form button[type="submit"]').click();
}
