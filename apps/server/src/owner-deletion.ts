import { instantOf } from '@akasha/core';
import type { Clock } from '@akasha/core';
import { type OwnerRecord } from './directory';
import { OwnerDeletionRefusal } from './enums';
import type { ServerStores } from './server-stores';

const NOTHING_LEFT = 0;
const BRAIN_NOT_ERASED_MESSAGE = 'Owner brain still holds sources after the erase; run the deletion again';
const OWNER_ROW_NOT_DELETED_MESSAGE = 'Owner row was not deleted; the owner is no longer suspended or was already deleted';

export type OwnerDirectoryCounts = {
  passkeys: number;
  invites: number;
  connectionBoxes: number;
  boxApprovals: number;
  spentRefreshTokens: number;
  challenges: number;
};

export type OwnerDeletionCounts = OwnerDirectoryCounts & {
  brainSources: number;
  mediaPreparations: number;
  storedObjects: number;
  oauthKeys: number;
};

export type OwnerDeletionStore = {
  countOwnerDirectoryRows: ({ ownerId }: { ownerId: string }) => Promise<OwnerDirectoryCounts>;
  deleteDirectoryRows: ({ ownerId }: { ownerId: string }) => Promise<void>;
  deleteOwnerRow: ({ ownerId }: { ownerId: string }) => Promise<boolean>;
  startOwnerDeletionAudit: ({ ownerId, removed, at }: { ownerId: string; removed: string; at: string }) => Promise<number>;
  finishOwnerDeletionAudit: ({ auditId, at }: { auditId: number; at: string }) => Promise<void>;
};

export type OauthStateStore = {
  keysOf: ({ ownerId }: { ownerId: string }) => Promise<string[]>;
  deleteAll: ({ ownerId }: { ownerId: string }) => Promise<number>;
};

export type BrainDeletionStore = {
  sourceCount: ({ ownerId }: { ownerId: string }) => Promise<number>;
  mediaSha256s: ({ ownerId }: { ownerId: string }) => Promise<string[]>;
  destroyPreparations: ({ ownerId, sha256s }: { ownerId: string; sha256s: string[] }) => Promise<void>;
  erase: ({ ownerId }: { ownerId: string }) => Promise<void>;
};

export type OwnerDeletionStores = {
  rows: OwnerDeletionStore;
  oauthState: OauthStateStore;
  brain: BrainDeletionStore;
};

export type OwnerDeletionResult = { refusal: OwnerDeletionRefusal; counts: null } | { refusal: null; counts: OwnerDeletionCounts };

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
    deletion.oauthState.keysOf({ ownerId }),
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
  await deletion.brain.destroyPreparations({ ownerId, sha256s: mediaSha256s });
  await deletion.brain.erase({ ownerId });
  await stores.mediaBlobStoreOf({ ownerId }).deleteAll();
  await deletion.rows.deleteDirectoryRows({ ownerId });
  await deletion.oauthState.deleteAll({ ownerId });
  await assertBrainErased({ stores, ownerId });
  const isOwnerRowDeleted = await deletion.rows.deleteOwnerRow({ ownerId });
  if (!isOwnerRowDeleted) throw new Error(OWNER_ROW_NOT_DELETED_MESSAGE);
  await deletion.rows.finishOwnerDeletionAudit({ auditId, at: instantOf({ clock }) });
  return planned;
}
