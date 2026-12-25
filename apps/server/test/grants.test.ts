import { AgentRole, ConnectionBoxState, OAuthErrorKind, OAuthPortError } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { connectionsWithClientNamesOf } from '../src/grants';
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
    listConnections: () => Promise.resolve([GRANT_CONNECTION]),
    lookupClient,
    listGrantPage: () => Promise.resolve({ grantIds: [], cursor: undefined }),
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
