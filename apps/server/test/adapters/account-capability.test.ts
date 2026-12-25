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

describe('list_connections on the account capability', () => {
  it('lists a grant that sits on a later page of the owner grants', async () => {
    const owner = await createOwner();
    const base = oauthPort();
    const paged: OAuthProviderPort = {
      ...base,
      listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [LATE_GRANT] }),
      lookupClient: async () => null,
    };
    const account = serverStoresOf({ env: testEnvironment }).accountCapabilityOf({
      ownerId: owner.ownerId,
      oauth: paged,
      clock: systemClock,
    });
    const connections = await account.listConnections();
    expect(connections.map((connection) => connection.grantId)).toEqual([LATE_GRANT.id]);
  });
});
