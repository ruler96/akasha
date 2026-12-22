import { env } from 'cloudflare:test';
import { systemClock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { redeemInvite, type NewPasskey } from '../src/directory';
import { instantOf } from '../src/time';
import { countRows, seedInvite, seedOpenInvite } from './invite-client';

const ALREADY_EXPIRED_SECONDS = -60;

function passkeyOf({ credentialId }: { credentialId: string }): NewPasskey {
  return { credentialId, publicKey: Uint8Array.from([1, 2, 3]), counter: 0, transports: ['internal'] };
}

async function redeem({
  tokenHash,
  ownerId,
  credentialId,
}: {
  tokenHash: string;
  ownerId: string;
  credentialId: string;
}): Promise<boolean> {
  return redeemInvite({
    directory: env.DIRECTORY,
    invite: { tokenHash, label: 'Test invite', ownerId: null },
    ownerId,
    displayName: 'Maria',
    passkey: passkeyOf({ credentialId }),
    at: instantOf({ clock: systemClock }),
  });
}

describe('invite redemption in the directory', () => {
  it('two redemptions of one invite, both holding the open invite, create one owner and one passkey', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const owners = await countRows({ table: 'owners' });
    const passkeys = await countRows({ table: 'passkeys' });
    const outcomes = await Promise.all([
      redeem({ tokenHash, ownerId: crypto.randomUUID(), credentialId: 'first-credential' }),
      redeem({ tokenHash, ownerId: crypto.randomUUID(), credentialId: 'second-credential' }),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(await countRows({ table: 'owners' })).toBe(owners + 1);
    expect(await countRows({ table: 'passkeys' })).toBe(passkeys + 1);
  });

  it('an expired invite redeems nothing', async () => {
    const { tokenHash } = await seedInvite({ ownerId: null, expiresInSeconds: ALREADY_EXPIRED_SECONDS });
    const owners = await countRows({ table: 'owners' });
    expect(await redeem({ tokenHash, ownerId: crypto.randomUUID(), credentialId: 'late-credential' })).toBe(false);
    expect(await countRows({ table: 'owners' })).toBe(owners);
  });

  it('a credential id that already exists fails the whole redemption and leaves the invite open', async () => {
    const taken = await seedOpenInvite({ ownerId: null });
    await redeem({ tokenHash: taken.tokenHash, ownerId: crypto.randomUUID(), credentialId: 'shared-credential' });
    const other = await seedOpenInvite({ ownerId: null });
    const owners = await countRows({ table: 'owners' });
    await expect(redeem({ tokenHash: other.tokenHash, ownerId: crypto.randomUUID(), credentialId: 'shared-credential' })).rejects.toThrow();
    expect(await countRows({ table: 'owners' })).toBe(owners);
    const row = await env.DIRECTORY.prepare('SELECT used_at FROM invites WHERE token_hash = ?').bind(other.tokenHash).first();
    expect(row).toEqual({ used_at: null });
  });
});
