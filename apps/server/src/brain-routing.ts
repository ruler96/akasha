import {
  AgentRole,
  allowedBoxesOf,
  type ChunkKind,
  type Clock,
  type Random,
  type RelationshipReview,
  type Sensitivity,
  type UserLocale,
} from '@akasha/core';
import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { AccountCapability } from './adapters/account-capability';
import { ConnectionCapability } from './adapters/connection-capability';
import { d1ConnectionSelectionStoreOf } from './adapters/d1-connection-selection-store';
import { issuedTokenPartsOf } from './issued-token';
import { DirectoryUnavailableError } from './directory';
import type { BrainGrant, BrainStore } from './brain-store';
import { directoryOf, publicOriginOf } from './config';
import { BindingName, requiredBindingOf } from './configuration';
import { MEDIA_PREPARATION_INSTANCE_SEPARATOR } from './constants';
import type { MediaPreparationDurableContainer } from './adapters/media-preparation-container';
import type { PreparationInstance } from './media-preparation-port';
import { propsSchema } from './token-props';
import { d1DirectoryStoreOf } from './adapters/d1-directory-store';

const DIRECTORY_UNAVAILABLE_MESSAGE = 'The directory cannot be read';

export type OpenBrain = {
  brain: DurableObjectStub<BrainStore>;
  grant: BrainGrant;
  ownerId: string;
  userLocale: UserLocale;
  edgeCeiling: Sensitivity;
  relationshipReview: RelationshipReview;
  ignoredChunkKinds: ChunkKind[];
  account: AccountCapability | null;
  connection: ConnectionCapability;
};

// NB ADR 0018: a preparation container is named by its owner and original, so no container is ever shared across owners.
export function preparationInstanceNameOf({ ownerId, sha256 }: PreparationInstance): string {
  return `${ownerId}${MEDIA_PREPARATION_INSTANCE_SEPARATOR}${sha256}`;
}

export function preparationStubOf({
  namespace,
  instance,
}: {
  namespace: NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
  instance: PreparationInstance;
}): DurableObjectStub<MediaPreparationDurableContainer> {
  return namespace.get(namespace.idFromName(preparationInstanceNameOf(instance)));
}

export function brainStubOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): DurableObjectStub<BrainStore> {
  const brain = requiredBindingOf({ env, name: BindingName.Brain });
  return brain.get(brain.idFromName(ownerId));
}

// NB ADR 0004: this is the only module that turns an owner id into a Durable Object stub; the id comes only from verified token props and the owner is re-checked in the directory on every call.
// NB ADR 0009: the grant box set is read from the directory on every call, so a change applies at once; no row means unanswered and behaves as every non-restricted box.
// NB ADR 0007: the only authority the brain receives over the directory and the grants is an account capability fixed to this owner, and only for the owner role.
export async function openBrain({
  env,
  props,
  token,
  helpers,
  clock,
  random,
}: {
  env: Cloudflare.Env;
  props: unknown;
  token: string | null;
  helpers: OAuthHelpers;
  clock: Clock;
  random: Random;
}): Promise<OpenBrain | null> {
  const parsed = propsSchema.safeParse(props);
  if (!parsed.success) return null;
  const { ownerId, role, clientId, signedInAt } = parsed.data;
  if (token === null) return null;
  const issued = issuedTokenPartsOf({ token });
  if (issued === null || issued.ownerId !== ownerId) return null;
  const [owner, selection] = await Promise.all([
    d1DirectoryStoreOf({ directory: directoryOf({ env }) }).findOwner({ ownerId }),
    d1ConnectionSelectionStoreOf({ directory: directoryOf({ env }) }).findSelection({ grantId: issued.grantId }),
  ]).catch(() => {
    throw new DirectoryUnavailableError(DIRECTORY_UNAVAILABLE_MESSAGE);
  });
  if (owner === null) return null;
  if (owner.suspendedAt !== null) return null;
  const isSignedInBeforeCutOff = owner.sessionsValidAfter !== null && signedInAt <= owner.sessionsValidAfter;
  if (isSignedInBeforeCutOff) return null;
  const account = role === AgentRole.Owner ? new AccountCapability({ ownerId, directory: directoryOf({ env }), helpers, clock }) : null;
  const connection = new ConnectionCapability({
    ownerId,
    grantId: issued.grantId,
    directory: directoryOf({ env }),
    origin: new URL(publicOriginOf({ env })).origin,
    clock,
    random,
  });
  return {
    brain: brainStubOf({ env, ownerId }),
    grant: { role, clientId, allowedBoxes: allowedBoxesOf({ selection }), isSetupNeeded: selection === null },
    ownerId,
    userLocale: owner.userLocale,
    edgeCeiling: owner.edgeCeiling,
    relationshipReview: owner.relationshipReview,
    ignoredChunkKinds: owner.ignoredChunkKinds,
    account,
    connection,
  };
}

// NB ADR 0004: an approval checks which of its slugs exist and the role reaches in its own owner's brain through this function, never through a stub of its own.
export function reachableSlugsOf({
  env,
  ownerId,
  role,
  slugs,
}: {
  env: Cloudflare.Env;
  ownerId: string;
  role: AgentRole;
  slugs: string[];
}): Promise<string[]> {
  return brainStubOf({ env, ownerId }).reachableSlugs({ role, slugs });
}
