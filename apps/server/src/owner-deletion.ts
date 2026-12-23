import type { Clock } from '@akasha/core';
import { type OwnerRecord } from './directory';
import { OwnerDeletionRefusal } from './enums';
import {
  brainMediaSha256sOf,
  brainSourceCountOf,
  deleteOauthState,
  destroyPreparationsOf,
  eraseBrain,
  oauthKeysOf,
} from './owner-deletion-stores';
import { d1OwnerDeletionStoreOf } from './d1-owner-deletion-store';
import type { OwnerDirectoryCounts } from './owner-deletion-stores';
import { r2MediaBlobStoreOf } from './media-blob-store';
import { instantOf } from './time';
import { directoryOf } from './config';
import { BindingName, optionalBindingOf, requiredBindingOf } from './configuration';
import { d1DirectoryStoreOf } from './d1-directory-store';

const NOTHING_LEFT = 0;
const BRAIN_NOT_ERASED_MESSAGE = 'Owner brain still holds sources after the erase; run the deletion again';
const OWNER_ROW_NOT_DELETED_MESSAGE = 'Owner row was not deleted; the owner is no longer suspended or was already deleted';

export type OwnerDeletionCounts = OwnerDirectoryCounts & {
  brainSources: number;
  mediaPreparations: number;
  storedObjects: number;
  oauthKeys: number;
};

export type OwnerDeletionResult = { refusal: OwnerDeletionRefusal; counts: null } | { refusal: null; counts: OwnerDeletionCounts };

function refusalOf({ owner, confirmation }: { owner: OwnerRecord | null; confirmation: string }): OwnerDeletionRefusal | null {
  if (owner === null) return OwnerDeletionRefusal.NotFound;
  if (owner.suspendedAt === null) return OwnerDeletionRefusal.NotSuspended;
  if (owner.displayName !== confirmation) return OwnerDeletionRefusal.ConfirmationMismatch;
  return null;
}

export async function countOwnerData({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): Promise<OwnerDeletionCounts> {
  const [brainSources, mediaSha256s, storedObjects, oauthKeys, directoryCounts] = await Promise.all([
    brainSourceCountOf({ env, ownerId }),
    brainMediaSha256sOf({ env, ownerId }),
    r2MediaBlobStoreOf({ env, ownerId }).count(),
    oauthKeysOf({ oauthNamespace: requiredBindingOf({ env, name: BindingName.OauthKv }), ownerId }),
    d1OwnerDeletionStoreOf({ directory: directoryOf({ env }) }).countOwnerDirectoryRows({ ownerId }),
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
  env,
  ownerId,
  confirmation,
}: {
  env: Cloudflare.Env;
  ownerId: string;
  confirmation: string;
}): Promise<OwnerDeletionResult> {
  const refusal = refusalOf({ owner: await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).findOwner({ ownerId }), confirmation });
  if (refusal !== null) return { refusal, counts: null };
  return { refusal: null, counts: await countOwnerData({ env, ownerId }) };
}

export function planOwnerDeletion({
  env,
  ownerId,
  confirmation,
}: {
  env: Cloudflare.Env;
  ownerId: string;
  confirmation: string;
}): Promise<OwnerDeletionResult> {
  return refusedOrCounted({ env, ownerId, confirmation });
}

// NB ADR 0023: a write admitted before suspension can land after the erase, so the brain is checked again and a run that finds it non-empty fails and is run again.
async function assertBrainErased({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): Promise<void> {
  const sources = await brainSourceCountOf({ env, ownerId });
  if (sources !== NOTHING_LEFT) throw new Error(BRAIN_NOT_ERASED_MESSAGE);
}

// NB ADR 0023: the steps run in the order the ADR gives, and each one is safe to repeat, so an interrupted deletion is resumed by running it again.
export async function deleteOwner({
  env,
  ownerId,
  confirmation,
  clock,
}: {
  env: Cloudflare.Env;
  ownerId: string;
  confirmation: string;
  clock: Clock;
}): Promise<OwnerDeletionResult> {
  const planned = await refusedOrCounted({ env, ownerId, confirmation });
  if (planned.counts === null) return planned;
  const ownerDeletionStore = d1OwnerDeletionStoreOf({ directory: directoryOf({ env }) });
  const auditId = await ownerDeletionStore.startOwnerDeletionAudit({
    ownerId,
    removed: JSON.stringify(planned.counts),
    at: instantOf({ clock }),
  });
  const mediaSha256s = await brainMediaSha256sOf({ env, ownerId });
  await destroyPreparationsOf({ namespace: optionalBindingOf({ env, name: BindingName.MediaPreparer }), ownerId, sha256s: mediaSha256s });
  await eraseBrain({ env, ownerId });
  await r2MediaBlobStoreOf({ env, ownerId }).deleteAll();
  await ownerDeletionStore.deleteDirectoryRows({ ownerId });
  await deleteOauthState({ oauthNamespace: requiredBindingOf({ env, name: BindingName.OauthKv }), ownerId });
  await assertBrainErased({ env, ownerId });
  const isOwnerRowDeleted = await ownerDeletionStore.deleteOwnerRow({ ownerId });
  if (!isOwnerRowDeleted) throw new Error(OWNER_ROW_NOT_DELETED_MESSAGE);
  await ownerDeletionStore.finishOwnerDeletionAudit({ auditId, at: instantOf({ clock }) });
  return planned;
}
