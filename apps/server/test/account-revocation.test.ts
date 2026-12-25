import { describe, expect, it } from 'vitest';
import { revokeConnectionOf, revokePasskeyOf, type AccountRevocationPort } from '../src/account-revocation';
import { PasskeyRevocation } from '../src/capabilities';

function fakeAccountOf({
  grantIds,
  credentialIds,
  isPasskeyDeleted = true,
}: {
  grantIds: string[];
  credentialIds: string[];
  isPasskeyDeleted?: boolean;
}): { account: AccountRevocationPort; calls: string[] } {
  const calls: string[] = [];
  const account: AccountRevocationPort = {
    grantIds: async () => {
      calls.push('grantIds');
      return grantIds;
    },
    allGrantIds: async () => {
      calls.push('allGrantIds');
      return grantIds;
    },
    revokeGrants: async ({ grantIds: revoked }) => {
      calls.push(`revoke:${revoked.join(',')}`);
    },
    passkeyCredentialIds: async () => credentialIds,
    deletePasskey: async ({ credentialId }) => {
      calls.push(`delete:${credentialId}`);
      return isPasskeyDeleted;
    },
  };
  return { account, calls };
}

describe('revokeConnectionOf', () => {
  it('revokes nothing and reports not found when the grant is not the owner’s', async () => {
    const { account, calls } = fakeAccountOf({ grantIds: ['g1'], credentialIds: [] });
    expect(await revokeConnectionOf({ account, grantId: 'g9' })).toBe(false);
    expect(calls).toEqual(['grantIds']);
  });

  it('revokes only the named grant and reports it revoked', async () => {
    const { account, calls } = fakeAccountOf({ grantIds: ['g1', 'g2'], credentialIds: [] });
    expect(await revokeConnectionOf({ account, grantId: 'g2' })).toBe(true);
    expect(calls).toEqual(['grantIds', 'revoke:g2']);
  });
});

describe('revokePasskeyOf', () => {
  it('reports not found when no passkey starts with the prefix', async () => {
    const { account, calls } = fakeAccountOf({ grantIds: ['g1'], credentialIds: ['abc123', 'def456'] });
    expect(await revokePasskeyOf({ account, credentialIdPrefix: 'zzz' })).toBe(PasskeyRevocation.NotFound);
    expect(calls).toEqual([]);
  });

  it('reports not found when the prefix matches more than one passkey', async () => {
    const { account, calls } = fakeAccountOf({ grantIds: ['g1'], credentialIds: ['abc123', 'abc456'] });
    expect(await revokePasskeyOf({ account, credentialIdPrefix: 'abc' })).toBe(PasskeyRevocation.NotFound);
    expect(calls).toEqual([]);
  });

  it('refuses to revoke the last passkey', async () => {
    const { account, calls } = fakeAccountOf({ grantIds: ['g1'], credentialIds: ['abc123'] });
    expect(await revokePasskeyOf({ account, credentialIdPrefix: 'abc' })).toBe(PasskeyRevocation.LastPasskey);
    expect(calls).toEqual([]);
  });

  it('revokes every grant before and after deleting the matched passkey', async () => {
    const { account, calls } = fakeAccountOf({ grantIds: ['g1', 'g2'], credentialIds: ['abc123', 'def456'] });
    expect(await revokePasskeyOf({ account, credentialIdPrefix: 'abc' })).toBe(PasskeyRevocation.Revoked);
    expect(calls).toEqual(['allGrantIds', 'revoke:g1,g2', 'delete:abc123', 'allGrantIds', 'revoke:g1,g2']);
  });

  it('reports the last passkey when the directory does not delete it', async () => {
    const { account } = fakeAccountOf({ grantIds: [], credentialIds: ['abc123', 'def456'], isPasskeyDeleted: false });
    expect(await revokePasskeyOf({ account, credentialIdPrefix: 'abc' })).toBe(PasskeyRevocation.LastPasskey);
  });
});
