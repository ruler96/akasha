import { destroyOwnerPreparations, type Clock } from '@akasha/core';
import { type OwnerRecord } from './types/directory.types';
import { OwnerDeletionRefusal } from './enums';
import { type ServerStores } from './types/server-stores.types';
import { deleteOauthState, oauthKeysOf } from './oauth-state';
import { instantOf } from './time';
import type { OwnerDeletionCounts, OwnerDeletionResult } from './types/owner-deletion.types';

const NOTHING_LEFT = 0;
const BRAIN_NOT_ERASED_MESSAGE = 'Owner brain still holds sources after the erase; run the deletion again';
const OWNER_ROW_NOT_DELETED_MESSAGE = 'Owner row was not deleted; the owner is no longer suspended or was already deleted';

function refusalOf({ owner, confirmation }: { owner: OwnerRecord | null; confirmation: string }): OwnerDeletionRefusal | null {
  if (owner === null) return OwnerDeletionRefusal.NotFound;
  if (owner.suspendedAt === null) return OwnerDeletionRefusal.NotSuspended;
  if (owner.displayName !== confirmation) return OwnerDeletionRefusal.ConfirmationMismatch;
  return null;
}

export async function countOwnerData({ stores, ownerId }: { stores: ServerStores; ownerId: string }): Promise<OwnerDeletionCounts> {
  const deletion = stores.ownerDeletion();
  const [brainSources, mediaSha256s, storedObjects, oauthKeys, directoryCounts] = await Promise.all([
    deletion.brain.sourceCount({ ownerId }),
    deletion.brain.mediaSha256s({ ownerId }),
    stores.mediaBlobStoreOf({ ownerId }).count(),
    oauthKeysOf({ oauthState: deletion.oauthState, ownerId }),
    deletion.rows.countOwnerDirectoryRows({ ownerId }),
  ]);
  return {
    brainSources,
    mediaPreparations: mediaSha256s.length,
    storedObjects,
    oauthKeys: oauthKeys.length,
    ...directoryCounts,
  };
}

async function refusedOrCounted({
  stores,
  ownerId,
  confirmation,
}: {
  stores: ServerStores;
  ownerId: string;
  confirmation: string;
}): Promise<OwnerDeletionResult> {
  const refusal = refusalOf({ owner: await stores.directory.findOwner({ ownerId }), confirmation });
  if (refusal !== null) return { refusal, counts: null };
  return { refusal: null, counts: await countOwnerData({ stores, ownerId }) };
}

export function planOwnerDeletion({
  stores,
  ownerId,
  confirmation,
}: {
  stores: ServerStores;
  ownerId: string;
  confirmation: string;
}): Promise<OwnerDeletionResult> {
  return refusedOrCounted({ stores, ownerId, confirmation });
}

// NB ADR 0023: a write admitted before suspension can land after the erase, so the brain is checked again and a run that finds it non-empty fails and is run again.
async function assertBrainErased({ stores, ownerId }: { stores: ServerStores; ownerId: string }): Promise<void> {
  const sources = await stores.ownerDeletion().brain.sourceCount({ ownerId });
  if (sources !== NOTHING_LEFT) throw new Error(BRAIN_NOT_ERASED_MESSAGE);
}

// NB ADR 0023: the owner row goes last and only while the owner is suspended, so an interrupted deletion can always be resumed.
async function deleteSuspendedOwnerRow({ stores, ownerId }: { stores: ServerStores; ownerId: string }): Promise<void> {
  const owner = await stores.directory.findOwner({ ownerId });
  if (owner === null || owner.suspendedAt === null) throw new Error(OWNER_ROW_NOT_DELETED_MESSAGE);
  const isOwnerRowDeleted = await stores.ownerDeletion().rows.deleteOwnerRow({ ownerId, suspendedAt: owner.suspendedAt });
  if (!isOwnerRowDeleted) throw new Error(OWNER_ROW_NOT_DELETED_MESSAGE);
}

// NB ADR 0023: the steps run in the order the ADR gives, and each one is safe to repeat, so an interrupted deletion is resumed by running it again.
export async function deleteOwner({
  stores,
  ownerId,
  confirmation,
  clock,
}: {
  stores: ServerStores;
  ownerId: string;
  confirmation: string;
  clock: Clock;
}): Promise<OwnerDeletionResult> {
  const planned = await refusedOrCounted({ stores, ownerId, confirmation });
  if (planned.counts === null) return planned;
  const deletion = stores.ownerDeletion();
  const auditId = await deletion.rows.startOwnerDeletionAudit({
    ownerId,
    removed: JSON.stringify(planned.counts),
    at: instantOf({ clock }),
  });
  const mediaSha256s = await deletion.brain.mediaSha256s({ ownerId });
  await destroyOwnerPreparations({ ownerId, sha256s: mediaSha256s, destroyInstance: deletion.brain.destroyPreparation });
  await deletion.brain.erase({ ownerId });
  await stores.mediaBlobStoreOf({ ownerId }).deleteAll();
  await deletion.rows.deleteDirectoryRows({ ownerId });
  await deleteOauthState({ oauthState: deletion.oauthState, ownerId });
  await assertBrainErased({ stores, ownerId });
  await deleteSuspendedOwnerRow({ stores, ownerId });
  await deletion.rows.finishOwnerDeletionAudit({ auditId, at: instantOf({ clock }) });
  return planned;
}
