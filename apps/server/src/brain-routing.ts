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
import type { OAuthProviderPort } from '@akasha/core';
import { issuedTokenPartsOf } from './issued-token';
import { DirectoryUnavailableError } from './directory';
import type { AccountCapabilityPort, ConnectionCapabilityPort } from './capabilities';
import type { BrainGrant } from './brain-store';
import type { BrainStub } from './brain-stub';
import { propsSchema } from './token-props';
import type { ServerStores } from './server-stores';
import { MEDIA_PREPARATION_INSTANCE_SEPARATOR } from './constants';
import type { ServerPorts } from './server-ports';
import type { PreparationInstance } from './media-preparation-port';

const DIRECTORY_UNAVAILABLE_MESSAGE = 'The directory cannot be read';

export type OpenBrain = {
  brain: BrainStub;
  grant: BrainGrant;
  ownerId: string;
  userLocale: UserLocale;
  edgeCeiling: Sensitivity;
  relationshipReview: RelationshipReview;
  ignoredChunkKinds: ChunkKind[];
  account: AccountCapabilityPort | null;
  connection: ConnectionCapabilityPort;
};

// NB ADR 0018: a preparation container is named by its owner and original, so no container is ever shared across owners.
export function preparationInstanceNameOf({ ownerId, sha256 }: PreparationInstance): string {
  return `${ownerId}${MEDIA_PREPARATION_INSTANCE_SEPARATOR}${sha256}`;
}

// NB ADR 0004: adapters/durable-object-stubs-adapter.ts is the only module that turns an owner id into a Durable Object stub; the id comes only from verified token props and the owner is re-checked in the directory on every call.
// NB ADR 0009: the grant box set is read from the directory on every call, so a change applies at once; no row means unanswered and behaves as every non-restricted box.
// NB ADR 0007: the only authority the brain receives over the directory and the grants is an account capability fixed to this owner, and only for the owner role.
export async function openBrain({
  publicOrigin,
  brainOf,
  stores,
  props,
  token,
  oauth,
  clock,
  random,
}: {
  publicOrigin: string;
  brainOf: ServerPorts['brainOf'];
  stores: ServerStores;
  props: unknown;
  token: string | null;
  oauth: OAuthProviderPort;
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
    stores.directory.findOwner({ ownerId }),
    stores.connectionSelections.findSelection({ grantId: issued.grantId }),
  ]).catch(() => {
    throw new DirectoryUnavailableError(DIRECTORY_UNAVAILABLE_MESSAGE);
  });
  if (owner === null) return null;
  if (owner.suspendedAt !== null) return null;
  const isSignedInBeforeCutOff = owner.sessionsValidAfter !== null && signedInAt <= owner.sessionsValidAfter;
  if (isSignedInBeforeCutOff) return null;
  const account = role === AgentRole.Owner ? stores.accountCapabilityOf({ ownerId, oauth, clock }) : null;
  const connection = stores.connectionCapabilityOf({
    ownerId,
    grantId: issued.grantId,
    origin: new URL(publicOrigin).origin,
    clock,
    random,
  });
  return {
    brain: brainOf({ ownerId }),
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
