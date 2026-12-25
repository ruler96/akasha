import { PasskeyRevocation, type AccountCapabilityPort } from './capabilities';

export type AccountRevocationPort = Pick<
  AccountCapabilityPort,
  'grantIds' | 'grantIdPage' | 'revokeGrants' | 'passkeyCredentialIds' | 'deletePasskey'
>;

const SOLE_PASSKEY_COUNT = 1;

async function revokeGrantPagesFrom({ account, cursor }: { account: AccountRevocationPort; cursor: string | undefined }): Promise<void> {
  const { grantIds, nextCursor } = await account.grantIdPage({ cursor });
  await account.revokeGrants({ grantIds });
  if (nextCursor === undefined) return;
  await revokeGrantPagesFrom({ account, cursor: nextCursor });
}

async function revokeEveryGrantOf({ account }: { account: AccountRevocationPort }): Promise<void> {
  await revokeGrantPagesFrom({ account, cursor: undefined });
}

export async function revokeConnectionOf({ account, grantId }: { account: AccountRevocationPort; grantId: string }): Promise<boolean> {
  const grantIds = await account.grantIds();
  if (!grantIds.includes(grantId)) return false;
  await account.revokeGrants({ grantIds: [grantId] });
  return true;
}

export async function revokePasskeyOf({
  account,
  credentialIdPrefix,
}: {
  account: AccountRevocationPort;
  credentialIdPrefix: string;
}): Promise<PasskeyRevocation> {
  const credentialIds = await account.passkeyCredentialIds();
  const matches = credentialIds.filter((credentialId) => credentialId.startsWith(credentialIdPrefix));
  const [match] = matches;
  if (match === undefined || matches.length > 1) return PasskeyRevocation.NotFound;
  if (credentialIds.length === SOLE_PASSKEY_COUNT) return PasskeyRevocation.LastPasskey;
  await revokeEveryGrantOf({ account });
  const isDeleted = await account.deletePasskey({ credentialId: match });
  if (!isDeleted) return PasskeyRevocation.LastPasskey;
  await revokeEveryGrantOf({ account });
  return PasskeyRevocation.Revoked;
}
