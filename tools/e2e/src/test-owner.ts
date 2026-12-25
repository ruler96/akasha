import { chmod, writeFile } from 'node:fs/promises';
import { AgentRole, RE_ENROLL_USER_NAME } from '@akasha/core';
import { enrollPasskey, openBrowser } from './browser';
import { INVITE_OPTIONS_STEP, PASSKEY_HOLDER_NAME, TOKEN_FILE_MODE } from './constants';
import { connect } from './oauth';
import type { E2ePorts } from './ports';

const JSON_HEADERS = { 'content-type': 'application/json' };
export const ADD_DEVICE_REFUSAL = 'Refused: this invite adds a device to an existing owner. Use an invite without an owner id.';
const INVITE_REFUSAL = 'Refused: the invite did not answer with registration options.';

type RegistrationOptions = { user: { name: string } };

async function registrationOptionsOf({ inviteAddress, ports }: { inviteAddress: string; ports: E2ePorts }): Promise<RegistrationOptions> {
  const response = await ports.fetcher(`${inviteAddress}/${INVITE_OPTIONS_STEP}`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, origin: new URL(inviteAddress).origin },
    body: JSON.stringify({ displayName: PASSKEY_HOLDER_NAME }),
  });
  if (!response.ok) throw new Error(INVITE_REFUSAL);
  return (await response.json()) as RegistrationOptions;
}

async function assertNewOwnerInvite({ inviteAddress, ports }: { inviteAddress: string; ports: E2ePorts }): Promise<void> {
  const options = await registrationOptionsOf({ inviteAddress, ports });
  if (options.user.name === RE_ENROLL_USER_NAME || options.user.name !== PASSKEY_HOLDER_NAME) throw new Error(ADD_DEVICE_REFUSAL);
}

export async function createTestOwner({
  inviteAddress,
  tokenFile,
  ports,
}: {
  inviteAddress: string;
  tokenFile: string;
  ports: E2ePorts;
}): Promise<void> {
  await assertNewOwnerInvite({ inviteAddress, ports });
  const signedIn = await openBrowser();
  try {
    await enrollPasskey({ page: signedIn.page, inviteAddress });
    const connection = await connect({ page: signedIn.page, role: AgentRole.Owner, ports });
    await writeFile(tokenFile, connection.accessToken, { mode: TOKEN_FILE_MODE });
    await chmod(tokenFile, TOKEN_FILE_MODE);
  } finally {
    await signedIn.browser.close();
  }
}
