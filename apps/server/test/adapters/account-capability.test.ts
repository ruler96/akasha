import { describe, expect, it } from 'vitest';
import { AgentRole, preparationInstanceNameOf, type OAuthGrant, type OAuthProviderPort } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { connectionsWithClientNamesOf } from '../../src/grants';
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
  return serverStoresOf({ env: testEnvironment, instanceNameOf: preparationInstanceNameOf }).accountCapabilityOf({
    ownerId: owner.ownerId,
    oauth,
    clock: systemClock,
  });
}

describe('the connection sources page of the account capability', () => {
  it('continues from the cursor of the owner grants', async () => {
    const owner = await createOwner();
    const paged: OAuthProviderPort = {
      ...oauthPort(),
      listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [LATE_GRANT] }),
    };
    const account = accountOf({ owner, oauth: paged });
    const first = await account.connectionSourcesPage({ cursor: undefined });
    expect(first).toEqual({ grants: [], selections: [], cursor: 'page-two' });
    const second = await account.connectionSourcesPage({ cursor: first.cursor });
    expect(second.grants.map((grant) => grant.id)).toEqual([LATE_GRANT.id]);
    expect(second.cursor).toBeUndefined();
  });

  it('lists the connection of a grant that sits on a later page of the owner grants', async () => {
    const owner = await createOwner();
    const paged: OAuthProviderPort = {
      ...oauthPort(),
      listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [LATE_GRANT] }),
      lookupClient: async () => null,
    };
    const connections = await connectionsWithClientNamesOf({ account: accountOf({ owner, oauth: paged }) });
    expect(connections.map((connection) => connection.grantId)).toEqual([LATE_GRANT.id]);
  });
});
