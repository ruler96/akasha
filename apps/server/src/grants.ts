import {
  boxesOfSelection,
  connectionBoxStateOf,
  OAuthErrorKind,
  OAuthPortError,
  redirectHostOf,
  roleOfGrant,
  selectionOfGrant,
  type OAuthGrant,
  type OAuthProviderPort,
} from '@akasha/core';
import { CONNECTIONS_LIMIT, MILLISECONDS_PER_SECOND } from './constants';
import type { GrantIdentity } from './types/grants.types';
import type { GrantRevocationPort } from './grant-port';
import type { Connection, ConnectionSources, GrantConnection, GrantPage } from './types/capabilities.types';
import type { AccountCapabilityPort } from './account-capability-port';

async function clientNameOf({
  lookupClient,
  clientId,
}: {
  lookupClient: OAuthProviderPort['lookupClient'];
  clientId: string;
}): Promise<string | null> {
  try {
    const client = await lookupClient({ clientId });
    if (client === null || client.clientName === undefined) return null;
    return client.clientName;
  } catch (error) {
    if (error instanceof OAuthPortError && error.kind === OAuthErrorKind.ClientMetadataUnavailable) return null;
    throw error;
  }
}

export async function grantIdentityOf({
  oauth,
  ownerId,
  grantId,
}: {
  oauth: OAuthProviderPort;
  ownerId: string;
  grantId: string;
}): Promise<GrantIdentity | null> {
  const grants = await allItemsOf({
    page: async ({ cursor }) => {
      const { items, cursor: nextCursor } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT, cursor });
      return { items, cursor: nextCursor };
    },
    cursor: undefined,
  });
  const grant = grants.find((item) => item.id === grantId);
  if (grant === undefined) return null;
  return { clientName: await clientNameOf({ lookupClient: oauth.lookupClient, clientId: grant.clientId }), role: roleOfGrant({ grant }) };
}

export function grantConnectionsOf({ grants, selections }: ConnectionSources): GrantConnection[] {
  return grants.map((grant) => {
    const selection = selectionOfGrant({ selections, grantId: grant.id });
    return {
      grantId: grant.id,
      clientId: grant.clientId,
      redirectHost: redirectHostOf({ redirectUri: grant.redirectUri }),
      role: roleOfGrant({ grant }),
      createdAt: new Date(grant.createdAt * MILLISECONDS_PER_SECOND).toISOString(),
      boxes: { state: connectionBoxStateOf({ selection }), boxes: boxesOfSelection({ selection }) },
    };
  });
}

async function connectionPageOf({ account, cursor }: { account: AccountCapabilityPort; cursor: string | undefined }) {
  const { grants, selections, cursor: nextCursor } = await account.connectionSourcesPage({ cursor });
  return { items: grantConnectionsOf({ grants, selections }), cursor: nextCursor };
}

export async function allItemsOf<Item>({
  page,
  cursor,
}: {
  page: ({ cursor }: { cursor: string | undefined }) => Promise<GrantPage<Item>>;
  cursor: string | undefined;
}): Promise<Item[]> {
  const { items, cursor: nextCursor } = await page({ cursor });
  if (nextCursor === undefined) return items;
  return [...items, ...(await allItemsOf({ page, cursor: nextCursor }))];
}

export async function connectionsWithClientNamesOf({ account }: { account: AccountCapabilityPort }): Promise<Connection[]> {
  const connections = await allItemsOf({ page: ({ cursor }) => connectionPageOf({ account, cursor }), cursor: undefined });
  return Promise.all(
    connections.map(async (connection) => ({
      grantId: connection.grantId,
      clientName: await clientNameOf({ lookupClient: ({ clientId }) => account.lookupClient({ clientId }), clientId: connection.clientId }),
      clientId: connection.clientId,
      redirectHost: connection.redirectHost,
      role: connection.role,
      createdAt: connection.createdAt,
      boxes: connection.boxes,
    })),
  );
}

export async function revokeGrantWithBoxes({ revocation, grantId }: { revocation: GrantRevocationPort; grantId: string }): Promise<void> {
  await revocation.revokeGrant({ grantId });
  await revocation.deleteSelection({ grantId });
}

export enum GrantStoreFailure {
  Unavailable = 'unavailable',
  Malformed = 'malformed',
}

export class GrantStoreError extends Error {
  readonly failure: GrantStoreFailure;

  constructor({ failure }: { failure: GrantStoreFailure }) {
    super(failure);
    this.failure = failure;
  }
}
