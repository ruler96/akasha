import { describe, expect, it } from 'vitest';
import { AgentRole, systemClock, type OAuthGrant, type OAuthProviderPort } from '@akasha/core';
import { serverStoresOf } from '../../src/adapters/server-stores';
import { oauthPort } from '../client';
import { testEnvironment } from './test-worker';
import { createOwner } from '../owners';

const LATE_GRANT: OAuthGrant = {
  id: 'grant-on-page-two',
  clientId: 'client-on-page-two',
  metadata: { role: AgentRole.Mentor },
  createdAt: 1,
};

function accountOf({ owner, oauth }: { owner: { ownerId: string }; oauth: OAuthProviderPort }) {
  return serverStoresOf({ env: testEnvironment }).accountCapabilityOf({ ownerId: owner.ownerId, oauth, clock: systemClock });
}

const PAGED_LISTING: Pick<OAuthProviderPort, 'listUserGrants'> = {
  listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [LATE_GRANT] }),
};

describe('revoke_connection on the account capability', () => {
  it('revokes a grant that sits on a later page of the owner grants', async () => {
    const owner = await createOwner();
    const revoked: string[] = [];
    const paged: OAuthProviderPort = {
      ...oauthPort(),
      ...PAGED_LISTING,
      revokeGrant: async ({ grantId }) => {
        revoked.push(grantId);
      },
    };
    expect(await accountOf({ owner, oauth: paged }).revokeConnection({ grantId: LATE_GRANT.id })).toBe(true);
    expect(revoked).toEqual([LATE_GRANT.id]);
  });
});

describe('list_connections on the account capability', () => {
  it('lists a grant that sits on a later page of the owner grants', async () => {
    const owner = await createOwner();
    const paged: OAuthProviderPort = { ...oauthPort(), ...PAGED_LISTING, lookupClient: async () => null };
    const connections = await accountOf({ owner, oauth: paged }).listConnections();
    expect(connections.map((connection) => connection.grantId)).toEqual([LATE_GRANT.id]);
  });
});
