import { AgentRole, ConnectionBoxState, OAuthErrorKind, OAuthPortError, type OAuthGrant, type OAuthProviderPort } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { connectionsWithClientNamesOf, grantIdentityOf } from '../src/grants';
import { oauthPort } from './client';
import { type AccountCapabilityPort, type GrantConnection } from '../src/types/capabilities.types';

const LOOKUP_FAILURE = 'lookup failed';

const GRANT_CONNECTION: GrantConnection = {
  grantId: 'grant-1',
  clientId: 'client-1',
  redirectHost: '127.0.0.1',
  role: AgentRole.Owner,
  createdAt: '2026-12-01T00:00:00.000Z',
  boxes: { state: ConnectionBoxState.All, boxes: [] },
};

function accountWithLookup({ lookupClient }: { lookupClient: AccountCapabilityPort['lookupClient'] }): AccountCapabilityPort {
  return {
    listConnectionPage: () => Promise.resolve({ items: [GRANT_CONNECTION], cursor: undefined }),
    lookupClient,
    listGrantPage: () => Promise.resolve({ items: [], cursor: undefined }),
    revokeGrant: () => Promise.resolve(),
    deleteSelection: () => Promise.resolve(),
    setUserLocale: () => Promise.resolve(),
    setEdgeExtractionCeiling: () => Promise.resolve(),
    setRelationshipReview: () => Promise.resolve(),
    setIgnoredChunkKinds: () => Promise.resolve(),
    listPasskeys: () => Promise.resolve([]),
    listPasskeyCredentialIds: () => Promise.resolve([]),
    deletePasskey: () => Promise.resolve(true),
  };
}

describe('connections with client names', () => {
  it('shows the client name of each connection and keeps the rest of its row', async () => {
    const account = accountWithLookup({
      lookupClient: () => Promise.resolve({ clientId: 'client-1', clientName: 'Claude' }),
    });
    expect(await connectionsWithClientNamesOf({ account })).toEqual([{ ...GRANT_CONNECTION, clientName: 'Claude' }]);
  });

  it('lists the connections of every page of the owner grants', async () => {
    const later: GrantConnection = { ...GRANT_CONNECTION, grantId: 'grant-2', clientId: 'client-2' };
    const account: AccountCapabilityPort = {
      ...accountWithLookup({ lookupClient: () => Promise.resolve(null) }),
      listConnectionPage: ({ cursor }) =>
        Promise.resolve(cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [later], cursor: undefined }),
    };
    const connections = await connectionsWithClientNamesOf({ account });
    expect(connections.map((connection) => connection.grantId)).toEqual(['grant-2']);
  });

  it('shows no client name when the client metadata is unavailable and keeps the row', async () => {
    const account = accountWithLookup({
      lookupClient: () =>
        Promise.reject(new OAuthPortError({ kind: OAuthErrorKind.ClientMetadataUnavailable, description: 'down', redirectTo: null })),
    });
    expect(await connectionsWithClientNamesOf({ account })).toEqual([{ ...GRANT_CONNECTION, clientName: null }]);
  });

  it('fails the whole list when the client lookup fails for another reason', async () => {
    const account = accountWithLookup({ lookupClient: () => Promise.reject(new Error(LOOKUP_FAILURE)) });
    await expect(connectionsWithClientNamesOf({ account })).rejects.toThrow(LOOKUP_FAILURE);
  });
});

describe('the identity of a grant', () => {
  it('is found on a later page of the owner grants', async () => {
    const lateGrant: OAuthGrant = { id: 'grant-on-page-two', clientId: 'client-2', metadata: { role: AgentRole.Mentor }, createdAt: 1 };
    const oauth: OAuthProviderPort = {
      ...oauthPort(),
      listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [lateGrant] }),
      lookupClient: async () => ({ clientId: 'client-2', clientName: 'Claude' }),
    };
    expect(await grantIdentityOf({ oauth, ownerId: 'owner-1', grantId: lateGrant.id })).toEqual({
      clientName: 'Claude',
      role: AgentRole.Mentor,
    });
  });
});
