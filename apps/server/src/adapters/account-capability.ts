import {
  boxesOfSelection,
  connectionBoxStateOf,
  redirectHostOf,
  roleOfGrant,
  selectionOfGrant,
  type AgentRole,
  type Clock,
  type ConnectionBoxSelection,
  type ConnectionBoxState,
  type OAuthGrant,
  type OAuthProviderPort,
  type ChunkKind,
  type RelationshipReview,
  type Sensitivity,
} from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { CONNECTIONS_LIMIT, CREDENTIAL_ID_PREFIX_LENGTH, MILLISECONDS_PER_SECOND } from '../constants';
import { type ConnectionSelectionStore } from '../types/connection-selection.types';
import { type DirectoryStore } from '../types/directory.types';
import { type AccountCapabilityPort, type GrantConnection, type GrantIdPage, type PasskeyListing } from '../types/capabilities.types';

import { instantOf } from '../time';

type AccountContext = {
  ownerId: string;
  directory: DirectoryStore;
  connectionSelections: ConnectionSelectionStore;
  oauth: OAuthProviderPort;
  clock: Clock;
};

// NB ADR 0007: the only way an owner tool touches the directory or the OAuth grants; the owner id is fixed at construction from verified token props. Revoking a passkey revokes every grant of the owner first and deletes the passkey last, so a failure leaves it in place to retry.
export class AccountCapability extends RpcTarget implements AccountCapabilityPort {
  readonly #context: AccountContext;

  constructor(context: AccountContext) {
    super();
    this.#context = context;
  }

  async #allGrantsFrom({ cursor }: { cursor: string | undefined }): Promise<OAuthGrant[]> {
    const { oauth, ownerId } = this.#context;
    const { items, cursor: nextCursor } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT, cursor });
    if (nextCursor === undefined) return items;
    return [...items, ...(await this.#allGrantsFrom({ cursor: nextCursor }))];
  }

  async listConnections(): Promise<GrantConnection[]> {
    const { connectionSelections, ownerId, oauth } = this.#context;
    const grants = await this.#allGrantsFrom({ cursor: undefined });
    const selections = await connectionSelections.listSelections({ ownerId });
    return Promise.all(
      grants.map(async (grant) => {
        const selection = selectionOfGrant({ selections, grantId: grant.id });
        return {
          grantId: grant.id,
          clientId: grant.clientId,
          redirectHost: redirectHostOf({ redirectUri: grant.redirectUri }),
          role: roleOfGrant({ grant }),
          createdAt: new Date(grant.createdAt * MILLISECONDS_PER_SECOND).toISOString(),
          boxes: { state: connectionBoxStateOf({ selection }), boxes: boxesOfSelection({ selection }) },
        };
      }),
    );
  }

  async lookupClient({ clientId }: { clientId: string }): ReturnType<OAuthProviderPort['lookupClient']> {
    return this.#context.oauth.lookupClient({ clientId });
  }

  async listGrantPage({ cursor }: { cursor: string | undefined }): Promise<GrantIdPage> {
    const { oauth, ownerId } = this.#context;
    const { items, cursor: nextCursor } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT, cursor });
    return { grantIds: items.map((grant) => grant.id), cursor: nextCursor };
  }

  async revokeGrant({ grantId }: { grantId: string }): Promise<void> {
    await this.#context.oauth.revokeGrant({ grantId, userId: this.#context.ownerId });
  }

  async deleteSelection({ grantId }: { grantId: string }): Promise<void> {
    await this.#context.connectionSelections.deleteSelection({ grantId });
  }

  async setUserLocale({ locale, timeZone }: { locale: string; timeZone: string }): Promise<void> {
    await this.#context.directory.setOwnerLocale({ ownerId: this.#context.ownerId, locale, timeZone });
  }

  async setEdgeExtractionCeiling({ ceiling }: { ceiling: Sensitivity }): Promise<void> {
    await this.#context.directory.setOwnerEdgeCeiling({ ownerId: this.#context.ownerId, ceiling });
  }

  async setRelationshipReview({ mode }: { mode: RelationshipReview }): Promise<void> {
    await this.#context.directory.setOwnerRelationshipReview({ ownerId: this.#context.ownerId, mode });
  }

  async setIgnoredChunkKinds({ ignoredKinds }: { ignoredKinds: ChunkKind[] }): Promise<void> {
    await this.#context.directory.setOwnerIgnoredChunkKinds({
      ownerId: this.#context.ownerId,
      ignoredKinds,
    });
  }

  async listPasskeys(): Promise<PasskeyListing[]> {
    const passkeys = await this.#context.directory.listPasskeys({ ownerId: this.#context.ownerId });
    return passkeys.map((passkey) => ({
      credentialIdPrefix: passkey.credentialId.slice(0, CREDENTIAL_ID_PREFIX_LENGTH),
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt,
    }));
  }

  async listPasskeyCredentialIds(): Promise<string[]> {
    const passkeys = await this.#context.directory.listPasskeys({ ownerId: this.#context.ownerId });
    return passkeys.map((passkey) => passkey.credentialId);
  }

  async deletePasskey({ credentialId, passkeyCount }: { credentialId: string; passkeyCount: number }): Promise<boolean> {
    const { directory, ownerId, clock } = this.#context;
    return directory.deletePasskey({ ownerId, credentialId, passkeyCount, at: instantOf({ clock }) });
  }
}
