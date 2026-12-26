import { systemClock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { PasskeyRevocation } from '../src/capabilities';
import { CREDENTIAL_ID_PREFIX_LENGTH } from '../src/constants';
import { serverPortsOf } from '../src/index';
import { deleteOwner } from '../src/owner-deletion';
import { revokePasskeyOf } from '../src/owner-tools';
import { type ServerStores } from '../src/types/server-stores.types';
import { testEnvironment } from './adapters/test-worker';
import { oauthPort } from './client';
import { enroll, seedOpenInvite } from './invite-client';
import { createOwner, suspendOwner } from './owners';
import { ownerRowCountOf, passkeyCountOf, reinstateOwner } from './adapters/owner-rows';

const OWNER_DISPLAY_NAME = 'Test owner';
const OWNER_ROW_NOT_DELETED_MESSAGE = 'Owner row was not deleted; the owner is no longer suspended or was already deleted';
const SINGLE_PASSKEY = 1;
const SINGLE_OWNER_ROW = 1;

describe('last passkey', () => {
  it('two revocations racing for the two passkeys of one owner leave the owner one passkey', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: oauthPort(),
    });
    const prefixOf = ({ credentialIdText }: { credentialIdText: string }): string => credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    const outcomes = await Promise.all([
      revokePasskeyOf({ account, credentialIdPrefix: prefixOf(existing.authenticator), clock: systemClock }),
      revokePasskeyOf({ account, credentialIdPrefix: prefixOf(added.authenticator), clock: systemClock }),
    ]);
    expect(outcomes.filter((outcome) => outcome === PasskeyRevocation.Revoked)).toHaveLength(1);
    expect(await passkeyCountOf({ ownerId: existing.ownerId })).toBe(SINGLE_PASSKEY);
  });
});

describe('owner row deletion', () => {
  it('fails the deletion and keeps the owner row when the owner stops being suspended after the checks', async () => {
    const owner = await createOwner();
    await suspendOwner({ owner });
    const real = serverPortsOf({ env: testEnvironment }).stores;
    const reinstatingStores: ServerStores = {
      ...real,
      ownerDeletion: () => {
        const deletion = real.ownerDeletion();
        return {
          ...deletion,
          rows: {
            ...deletion.rows,
            deleteDirectoryRows: async ({ ownerId }) => {
              await deletion.rows.deleteDirectoryRows({ ownerId });
              await reinstateOwner({ ownerId });
            },
          },
        };
      },
    };
    await expect(
      deleteOwner({ stores: reinstatingStores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock }),
    ).rejects.toThrow(OWNER_ROW_NOT_DELETED_MESSAGE);
    expect(await ownerRowCountOf({ ownerId: owner.ownerId })).toBe(SINGLE_OWNER_ROW);
  });
});
