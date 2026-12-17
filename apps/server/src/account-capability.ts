import { AgentRole } from '@akasha/core';
import { CimdFetchError, type GrantSummary, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { RpcTarget } from 'cloudflare:workers';
import { z } from 'zod';
import { CONNECTIONS_LIMIT, CREDENTIAL_ID_PREFIX_LENGTH, MILLISECONDS_PER_SECOND } from './constants';
import { deletePasskey, listPasskeys } from './directory';

export enum PasskeyRevocation {
  Revoked = 'revoked',
  NotFound = 'not_found',
  LastPasskey = 'last_passkey',
}

export type Connection = {
  grantId: string;
  clientName: string | null;
  clientId: string;
  redirectHost: string | null;
  role: AgentRole;
  createdAt: string;
};

export type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };

type AccountContext = { ownerId: string; directory: D1Database; helpers: OAuthHelpers };

const SOLE_PASSKEY_COUNT = 1;
const grantMetadataSchema = z.object({ role: z.enum(AgentRole) });

function redirectHostOf({ redirectUri }: { redirectUri: string | undefined }): string | null {
  if (redirectUri === undefined) return null;
  return new URL(redirectUri).hostname;
}

// NB ADR 0007: the only way an owner tool touches the directory or the OAuth grants; the owner id is fixed at construction from verified token props. Revoking a passkey revokes every grant of the owner first and deletes the passkey last, so a failure leaves it in place to retry.
export class AccountCapability extends RpcTarget {
  readonly #context: AccountContext;

  constructor(context: AccountContext) {
    super();
    this.#context = context;
  }

  async #clientNameOf({ clientId }: { clientId: string }): Promise<string | null> {
    try {
      const client = await this.#context.helpers.lookupClient(clientId);
      if (client === null || client.clientName === undefined) return null;
      return client.clientName;
    } catch (error) {
      if (error instanceof CimdFetchError) return null;
      throw error;
    }
  }

  async #grants(): Promise<GrantSummary[]> {
    const { items } = await this.#context.helpers.listUserGrants(this.#context.ownerId, { limit: CONNECTIONS_LIMIT });
    return items;
  }

  async #revokeGrantsFrom({ cursor }: { cursor: string | undefined }): Promise<void> {
    const { helpers, ownerId } = this.#context;
    const { items, cursor: nextCursor } = await helpers.listUserGrants(ownerId, { limit: CONNECTIONS_LIMIT, cursor });
    await Promise.all(items.map((grant) => helpers.revokeGrant(grant.id, ownerId)));
    if (nextCursor === undefined) return;
    await this.#revokeGrantsFrom({ cursor: nextCursor });
  }

  async listConnections(): Promise<Connection[]> {
    const grants = await this.#grants();
    return Promise.all(
      grants.map(async (grant) => ({
        grantId: grant.id,
        clientName: await this.#clientNameOf({ clientId: grant.clientId }),
        clientId: grant.clientId,
        redirectHost: redirectHostOf({ redirectUri: grant.redirectUri }),
        role: grantMetadataSchema.parse(grant.metadata).role,
        createdAt: new Date(grant.createdAt * MILLISECONDS_PER_SECOND).toISOString(),
      })),
    );
  }

  async revokeConnection({ grantId }: { grantId: string }): Promise<boolean> {
    const grants = await this.#grants();
    if (!grants.some((grant) => grant.id === grantId)) return false;
    await this.#context.helpers.revokeGrant(grantId, this.#context.ownerId);
    return true;
  }

  async listPasskeys(): Promise<PasskeyListing[]> {
    const passkeys = await listPasskeys({ directory: this.#context.directory, ownerId: this.#context.ownerId });
    return passkeys.map((passkey) => ({
      credentialIdPrefix: passkey.credentialId.slice(0, CREDENTIAL_ID_PREFIX_LENGTH),
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt,
    }));
  }

  async revokePasskey({ credentialIdPrefix }: { credentialIdPrefix: string }): Promise<PasskeyRevocation> {
    const { directory, ownerId } = this.#context;
    const passkeys = await listPasskeys({ directory, ownerId });
    const matches = passkeys.filter((passkey) => passkey.credentialId.startsWith(credentialIdPrefix));
    const [match] = matches;
    if (match === undefined || matches.length > 1) return PasskeyRevocation.NotFound;
    if (passkeys.length === SOLE_PASSKEY_COUNT) return PasskeyRevocation.LastPasskey;
    await this.#revokeGrantsFrom({ cursor: undefined });
    const isDeleted = await deletePasskey({ directory, ownerId, credentialId: match.credentialId });
    if (!isDeleted) return PasskeyRevocation.LastPasskey;
    await this.#revokeGrantsFrom({ cursor: undefined });
    return PasskeyRevocation.Revoked;
  }
}
