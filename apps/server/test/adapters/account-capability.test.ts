import { describe, expect, it } from 'vitest';
import { AgentRole, systemClock, type OAuthGrant, type OAuthProviderPort } from '@akasha/core';
import { serverStoresOf } from '../../src/adapters/server-stores';
import { oauthPort } from '../client';
import { testEnvironment } from './test-worker';
import { createOwner } from '../owners';
import { revokeConnectionOf } from '../../src/account-revocation';

const LATE_GRANT: OAuthGrant = {
  id: 'grant-on-page-two',
  clientId: 'client-on-page-two',
  metadata: { role: AgentRole.Mentor },
  createdAt: 1,
};

describe('revoke_connection on the account capability', () => {
  it('revokes a grant that sits on a later page of the owner grants', async () => {
    const owner = await createOwner();
    const revoked: string[] = [];
    const base = oauthPort();
    const paged: OAuthProviderPort = {
      ...base,
      listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [LATE_GRANT] }),
      revokeGrant: async ({ grantId }) => {
        revoked.push(grantId);
      },
    };
    const account = serverStoresOf({ env: testEnvironment }).accountCapabilityOf({
      ownerId: owner.ownerId,
      oauth: paged,
      clock: systemClock,
    });
    expect(await revokeConnectionOf({ account, grantId: LATE_GRANT.id })).toBe(true);
    expect(revoked).toEqual([LATE_GRANT.id]);
  });
});
