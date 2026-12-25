import {
  instantOf,
  type ChunkKind,
  type Clock,
  type Connection,
  type GrantAdministration,
  type RelationshipReview,
  type Sensitivity,
} from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { CREDENTIAL_ID_PREFIX_LENGTH } from '../constants';
import type { DirectoryStore } from '../directory';
import { type AccountCapabilityPort, type PasskeyListing, PasskeyRevocation } from '../capabilities';

type AccountContext = {
  ownerId: string;
  directory: DirectoryStore;
  grants: GrantAdministration;
  clock: Clock;
};

const SOLE_PASSKEY_COUNT = 1;

// NB ADR 0007: the only way an owner tool touches the directory or the OAuth grants; the owner id is fixed at construction from verified token props. Revoking a passkey revokes every grant of the owner first and deletes the passkey last, so a failure leaves it in place to retry.
export class AccountCapability extends RpcTarget implements AccountCapabilityPort {
  readonly #context: AccountContext;

  constructor(context: AccountContext) {
    super();
    this.#context = context;
  }

  listConnections(): Promise<Connection[]> {
    return this.#context.grants.connectionsOf({ ownerId: this.#context.ownerId });
  }

  revokeConnection({ grantId }: { grantId: string }): Promise<boolean> {
    return this.#context.grants.revokeConnection({ ownerId: this.#context.ownerId, grantId });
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

  async revokePasskey({ credentialIdPrefix }: { credentialIdPrefix: string }): Promise<PasskeyRevocation> {
    const { directory, ownerId } = this.#context;
    const passkeys = await directory.listPasskeys({ ownerId });
    const matches = passkeys.filter((passkey) => passkey.credentialId.startsWith(credentialIdPrefix));
    const [match] = matches;
    if (match === undefined || matches.length > 1) return PasskeyRevocation.NotFound;
    if (passkeys.length === SOLE_PASSKEY_COUNT) return PasskeyRevocation.LastPasskey;
    await this.#context.grants.revokeAllConnections({ ownerId });
    const isDeleted = await directory.deletePasskey({
      ownerId,
      credentialId: match.credentialId,
      at: instantOf({ clock: this.#context.clock }),
    });
    if (!isDeleted) return PasskeyRevocation.LastPasskey;
    await this.#context.grants.revokeAllConnections({ ownerId });
    return PasskeyRevocation.Revoked;
  }
}
