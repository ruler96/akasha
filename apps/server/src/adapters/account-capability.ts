import {
  connectionBoxStateOf,
  type AgentRole,
  type Clock,
  type ConnectionBoxSelection,
  type ConnectionBoxState,
  type ChunkKind,
  type RelationshipReview,
  type Sensitivity,
} from '@akasha/core';
import type { GrantSummary, OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { RpcTarget } from 'cloudflare:workers';
import { CONNECTIONS_LIMIT, CREDENTIAL_ID_PREFIX_LENGTH, MILLISECONDS_PER_SECOND } from '../constants';
import type { ConnectionSelectionStore, GrantSelection } from '../connection-selection';
import type { DirectoryStore } from '../directory';
import { type AccountCapabilityPort, type Connection, type PasskeyListing, PasskeyRevocation } from '../capabilities';

import { clientNameOf, revokeGrantWithBoxes, roleOfGrant } from '../grants';
import { instantOf } from '../time';

type AccountContext = {
  ownerId: string;
  directory: DirectoryStore;
  connectionSelections: ConnectionSelectionStore;
  helpers: OAuthHelpers;
  clock: Clock;
};

const SOLE_PASSKEY_COUNT = 1;

function selectionOfGrant({ selections, grantId }: { selections: GrantSelection[]; grantId: string }): ConnectionBoxSelection | null {
  const found = selections.find((candidate) => candidate.grantId === grantId);
  if (found === undefined) return null;
  return found.selection;
}

function boxesOfSelection({ selection }: { selection: ConnectionBoxSelection | null }): string[] {
  if (selection === null) return [];
  return selection.boxes;
}

function redirectHostOf({ redirectUri }: { redirectUri: string | undefined }): string | null {
  if (redirectUri === undefined) return null;
  return new URL(redirectUri).hostname;
}

// NB ADR 0007: the only way an owner tool touches the directory or the OAuth grants; the owner id is fixed at construction from verified token props. Revoking a passkey revokes every grant of the owner first and deletes the passkey last, so a failure leaves it in place to retry.
export class AccountCapability extends RpcTarget implements AccountCapabilityPort {
  readonly #context: AccountContext;

  constructor(context: AccountContext) {
    super();
    this.#context = context;
  }

  async #grants(): Promise<GrantSummary[]> {
    const { items } = await this.#context.helpers.listUserGrants(this.#context.ownerId, { limit: CONNECTIONS_LIMIT });
    return items;
  }

  async #revokeGrantsFrom({ cursor }: { cursor: string | undefined }): Promise<void> {
    const { helpers, ownerId, connectionSelections } = this.#context;
    const { items, cursor: nextCursor } = await helpers.listUserGrants(ownerId, { limit: CONNECTIONS_LIMIT, cursor });
    await Promise.all(
      items.map((grant) => revokeGrantWithBoxes({ helpers, selections: connectionSelections, grantId: grant.id, ownerId })),
    );
    if (nextCursor === undefined) return;
    await this.#revokeGrantsFrom({ cursor: nextCursor });
  }

  async listConnections(): Promise<Connection[]> {
    const { connectionSelections, ownerId, helpers } = this.#context;
    const grants = await this.#grants();
    const selections = await connectionSelections.listSelections({ ownerId });
    return Promise.all(
      grants.map(async (grant) => {
        const selection = selectionOfGrant({ selections, grantId: grant.id });
        return {
          grantId: grant.id,
          clientName: await clientNameOf({ helpers, clientId: grant.clientId }),
          clientId: grant.clientId,
          redirectHost: redirectHostOf({ redirectUri: grant.redirectUri }),
          role: roleOfGrant({ grant }),
          createdAt: new Date(grant.createdAt * MILLISECONDS_PER_SECOND).toISOString(),
          boxes: { state: connectionBoxStateOf({ selection }), boxes: boxesOfSelection({ selection }) },
        };
      }),
    );
  }

  async revokeConnection({ grantId }: { grantId: string }): Promise<boolean> {
    const { helpers, connectionSelections, ownerId } = this.#context;
    const grants = await this.#grants();
    if (!grants.some((grant) => grant.id === grantId)) return false;
    await revokeGrantWithBoxes({ helpers, selections: connectionSelections, grantId, ownerId });
    return true;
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
    await this.#revokeGrantsFrom({ cursor: undefined });
    const isDeleted = await directory.deletePasskey({
      ownerId,
      credentialId: match.credentialId,
      at: instantOf({ clock: this.#context.clock }),
    });
    if (!isDeleted) return PasskeyRevocation.LastPasskey;
    await this.#revokeGrantsFrom({ cursor: undefined });
    return PasskeyRevocation.Revoked;
  }
}
