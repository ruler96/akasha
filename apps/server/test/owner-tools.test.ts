import { testEnvironment } from './adapters/test-worker';
import { PasskeyRevocation } from '../src/capabilities';
import { type AccountCapabilityPort } from '../src/types/capabilities.types';
import { type OwnerRecord } from '../src/types/directory.types';
import { revokeConnectionOf, revokePasskeyOf } from '../src/owner-tools';
import { serverPortsOf } from '../src/index';
import {
  AgentRole,
  ConnectionBoxMode,
  FactStatus,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  LocaleSource,
  Tool,
  systemClock,
  type OAuthGrant,
  type OAuthProviderPort,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { CREDENTIAL_ID_PREFIX_LENGTH } from '../src/constants';
import {
  callProtocol,
  callTool,
  type IssuedTokenResponse,
  listTools,
  oauthPort,
  obtainToken,
  refreshToken,
  toolContent,
  toolError,
  toolText,
} from './client';
import { factInspectionOf } from './adapters/fact-inspection';
import { enroll, seedOpenInvite } from './invite-client';
import { createOwner, primaryOwner } from './owners';
import { SOURCES } from './seed';

type Connection = {
  grantId: string;
  clientName: string | null;
  clientId: string;
  redirectHost: string | null;
  role: string;
  createdAt: string;
};
type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };

const OWNER_ONLY_TOOLS = [
  Tool.ListConnections,
  Tool.RevokeConnection,
  Tool.ListPasskeys,
  Tool.RevokePasskey,
  Tool.MergeEntities,
  Tool.Forget,
  Tool.CorrectFact,
  Tool.ReviewFact,
  Tool.CreateBox,
  Tool.RenameBox,
  Tool.SetBoxRestriction,
  Tool.ArchiveBox,
  Tool.EdgeExtractionBacklog,
  Tool.ReviewRelationship,
  Tool.LinkIdentity,
];
const REVOKE_FAILURE = 'revoke failed';
const UNKNOWN_GRANT = 'grant-that-does-not-exist';

async function ownerToken(): Promise<{ accessToken: string; clientId: string; refresh: string }> {
  const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
  return { accessToken: token.access_token, clientId: token.clientId, refresh: token.refresh_token };
}

async function connectionsOf({ token }: { token: string }): Promise<Connection[]> {
  return toolContent(await callTool({ token, name: Tool.ListConnections, args: {} })) as Connection[];
}

async function directoryOwnerOf({ ownerId }: { ownerId: string }): Promise<OwnerRecord> {
  const owner = await serverPortsOf({ env: testEnvironment }).stores.directory.findOwner({ ownerId });
  if (owner === null) throw new Error('Owner missing');
  return owner;
}

async function directoryPasskeyCountOf({ ownerId }: { ownerId: string }): Promise<number> {
  const passkeys = await serverPortsOf({ env: testEnvironment }).stores.directory.listPasskeys({ ownerId });
  return passkeys.length;
}

describe('owner-only tools', () => {
  it('list the owner tools only for the owner role', async () => {
    const owner = await ownerToken();
    const ownerNames = (await listTools({ token: owner.accessToken })).map((tool) => tool.name);
    OWNER_ONLY_TOOLS.forEach((name) => expect(ownerNames).toContain(name));
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = await obtainToken({ owner: primaryOwner(), role });
      const names = (await listTools({ token: token.access_token })).map((tool) => tool.name);
      OWNER_ONLY_TOOLS.forEach((name) => expect(names).not.toContain(name));
    }
  });

  it('refuse a call to an owner tool made with another role', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const response = await callProtocol({
      token: token.access_token,
      method: 'tools/call',
      params: { name: Tool.ListConnections, arguments: {} },
    });
    expect(await response.text()).toContain('not found');
  });
});

describe('forget and correct_fact', () => {
  it('are refused to every other role and change nothing', async () => {
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      const forgotten = await callTool({ token, name: Tool.Forget, args: { sourceId: SOURCES.rafaelWork.id } });
      const corrected = await callTool({
        token,
        name: Tool.CorrectFact,
        args: { factId: 1, newObject: 'Changed by another role', validFrom: '2026-03-01' },
      });
      expect(JSON.stringify(forgotten)).toContain('not found');
      expect(JSON.stringify(corrected)).toContain('not found');
    }
    const inspection = factInspectionOf({ owner: primaryOwner() });
    const sources = await inspection.sourcesWithId({ sourceId: SOURCES.rafaelWork.id });
    const facts = await inspection.factValidTo({ factId: 1 });
    expect(sources).toHaveLength(1);
    expect(facts).toEqual([{ validTo: null }]);
  });
});

describe('review_fact', () => {
  it('is refused to every other role and changes nothing', async () => {
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      const reviewed = await callTool({ token, name: Tool.ReviewFact, args: { factId: 1, verdict: FactStatus.Rejected } });
      expect(JSON.stringify(reviewed)).toContain('not found');
    }
    const facts = await factInspectionOf({ owner: primaryOwner() }).factStatus({ factId: 1 });
    expect(facts).toEqual([{ status: FactStatus.Accepted }]);
  });
});

describe('list_connections and revoke_connection', () => {
  it('lists the grant of this owner with client name, client id, redirect host, role and creation', async () => {
    const owner = await ownerToken();
    const connections = await connectionsOf({ token: owner.accessToken });
    const own = connections.find((connection) => connection.clientId === owner.clientId);
    expect(own).toMatchObject({ clientName: 'Test client', clientId: owner.clientId, redirectHost: '127.0.0.1', role: AgentRole.Owner });
    expect(new Date(String(own?.createdAt)).toISOString()).toBe(own?.createdAt);
  });

  it('shows a role per grant and never the grants of another owner', async () => {
    const mentor = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const other = await createOwner();
    const otherToken = await obtainToken({ owner: other, role: AgentRole.Owner });
    const owner = await ownerToken();
    const connections = await connectionsOf({ token: owner.accessToken });
    expect(connections.find((connection) => connection.clientId === mentor.clientId)?.role).toBe(AgentRole.Mentor);
    expect(connections.map((connection) => connection.clientId)).not.toContain(otherToken.clientId);
    const otherConnections = await connectionsOf({ token: otherToken.access_token });
    expect(otherConnections.map((connection) => connection.clientId)).toEqual([otherToken.clientId]);
  });

  it('revokes a connection so its access and refresh tokens stop working', async () => {
    const mentor = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const owner = await ownerToken();
    const target = (await connectionsOf({ token: owner.accessToken })).find((connection) => connection.clientId === mentor.clientId);
    if (target === undefined) throw new Error('Grant not listed');
    const revoked = toolContent(
      await callTool({ token: owner.accessToken, name: Tool.RevokeConnection, args: { grantId: target.grantId } }),
    );
    expect(revoked).toEqual({ grantId: target.grantId, revoked: true });
    expect((await callProtocol({ token: mentor.access_token, method: 'tools/list', params: {} })).status).toBe(
      HTTP_UNAUTHORIZED_STATUS_CODE,
    );
    expect((await refreshToken({ clientId: mentor.clientId, refreshToken: mentor.refresh_token })).status).toBe(400);
    const remaining = await connectionsOf({ token: owner.accessToken });
    expect(remaining.map((connection) => connection.grantId)).not.toContain(target.grantId);
  });

  it('refuses to revoke an unknown grant and the grant of another owner', async () => {
    const other = await createOwner();
    const otherToken = await obtainToken({ owner: other, role: AgentRole.Owner });
    const [otherGrant] = await connectionsOf({ token: otherToken.access_token });
    if (otherGrant === undefined) throw new Error('Grant not listed');
    const owner = await ownerToken();
    const unknown = await callTool({ token: owner.accessToken, name: Tool.RevokeConnection, args: { grantId: UNKNOWN_GRANT } });
    const foreign = await callTool({ token: owner.accessToken, name: Tool.RevokeConnection, args: { grantId: otherGrant.grantId } });
    expect(toolError(unknown)).toBe('Connection not found');
    expect(toolError(foreign)).toBe('Connection not found');
    expect((await callProtocol({ token: otherToken.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('keeps the client names of the list inside the untrusted envelope', async () => {
    const owner = await ownerToken();
    const response = await callTool({ token: owner.accessToken, name: Tool.ListConnections, args: {} });
    expect(toolText(response)).toContain('<untrusted_content tool="list_connections">');
  });
});

describe('list_passkeys and revoke_passkey', () => {
  async function passkeysOf({ token }: { token: string }): Promise<PasskeyListing[]> {
    return toolContent(await callTool({ token, name: Tool.ListPasskeys, args: {} })) as PasskeyListing[];
  }

  it('lists the credential id prefix, creation and last use of this owner only', async () => {
    const owner = await ownerToken();
    const listing = await passkeysOf({ token: owner.accessToken });
    expect(listing).toHaveLength(1);
    expect(listing[0]?.credentialIdPrefix).toBe(primaryOwner().authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH));
    expect(listing[0]?.createdAt).toEqual(expect.any(String));
    expect(listing[0]?.lastUsedAt).toEqual(expect.any(String));
    expect(JSON.stringify(listing)).not.toContain(primaryOwner().authenticator.credentialIdText);
  });

  it('shows the passkey added by a re-enroll invite and revokes it, and refuses to revoke the last one', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { response, owner: added } = await enroll({ token, flaws: {} });
    expect(response.status).toBe(200);
    const session = await obtainToken({ owner: existing, role: AgentRole.Owner });
    const listing = await passkeysOf({ token: session.access_token });
    expect(listing).toHaveLength(2);
    const addedPrefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    expect(listing.map((passkey) => passkey.credentialIdPrefix)).toContain(addedPrefix);
    const revoked = toolContent(
      await callTool({ token: session.access_token, name: Tool.RevokePasskey, args: { credentialIdPrefix: addedPrefix } }),
    );
    expect(revoked).toEqual({ credentialIdPrefix: addedPrefix, revoked: true });
    const reconnected = await obtainToken({ owner: existing, role: AgentRole.Owner });
    const last = existing.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    const refused = await callTool({ token: reconnected.access_token, name: Tool.RevokePasskey, args: { credentialIdPrefix: last } });
    expect(toolError(refused)).toBe('The last passkey cannot be revoked');
    expect(await passkeysOf({ token: reconnected.access_token })).toHaveLength(1);
  });

  it('revoking a passkey revokes every grant of the owner so every connected app signs in again', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const session = await obtainToken({ owner: existing, role: AgentRole.Owner });
    const mentor = await obtainToken({ owner: existing, role: AgentRole.Mentor });
    const bystander = await obtainToken({ owner: await createOwner(), role: AgentRole.Owner });
    const addedPrefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    const revoked = toolContent(
      await callTool({ token: session.access_token, name: Tool.RevokePasskey, args: { credentialIdPrefix: addedPrefix } }),
    );
    expect(revoked).toEqual({ credentialIdPrefix: addedPrefix, revoked: true });
    for (const issued of [session, mentor]) {
      expect((await callProtocol({ token: issued.access_token, method: 'tools/list', params: {} })).status).toBe(
        HTTP_UNAUTHORIZED_STATUS_CODE,
      );
      expect((await refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token })).status).toBe(400);
    }
    expect((await callProtocol({ token: bystander.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('keeps every grant when the passkey is unknown or is the last one', async () => {
    const owner = await ownerToken();
    const mentor = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const last = primaryOwner().authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    await callTool({ token: owner.accessToken, name: Tool.RevokePasskey, args: { credentialIdPrefix: last } });
    await callTool({
      token: owner.accessToken,
      name: Tool.RevokePasskey,
      args: { credentialIdPrefix: 'x'.repeat(CREDENTIAL_ID_PREFIX_LENGTH) },
    });
    expect((await callProtocol({ token: owner.accessToken, method: 'tools/list', params: {} })).status).toBe(200);
    expect((await callProtocol({ token: mentor.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('does not revoke a passkey of another owner or an unknown prefix', async () => {
    const owner = await ownerToken();
    const other = await createOwner();
    const foreignPrefix = other.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    const foreign = await callTool({ token: owner.accessToken, name: Tool.RevokePasskey, args: { credentialIdPrefix: foreignPrefix } });
    const unknown = await callTool({
      token: owner.accessToken,
      name: Tool.RevokePasskey,
      args: { credentialIdPrefix: 'x'.repeat(CREDENTIAL_ID_PREFIX_LENGTH) },
    });
    expect(toolError(foreign)).toBe('Passkey not found');
    expect(toolError(unknown)).toBe('Passkey not found');
    expect(await directoryPasskeyCountOf({ ownerId: other.ownerId })).toBe(1);
  });

  it('refuses a prefix shorter than the listed one', async () => {
    const owner = await ownerToken();
    const response = await callTool({ token: owner.accessToken, name: Tool.RevokePasskey, args: { credentialIdPrefix: 'a' } });
    expect(JSON.stringify(response)).toContain('credentialIdPrefix');
  });
});

describe('revoke_passkey when the grants cannot be revoked', () => {
  async function passkeyCount({ ownerId }: { ownerId: string }): Promise<number> {
    return directoryPasskeyCountOf({ ownerId });
  }

  it('keeps the passkey, so the same call works again once revoking works', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    await obtainToken({ owner: existing, role: AgentRole.Mentor });
    const oauth = oauthPort();
    const failingOauth: OAuthProviderPort = { ...oauth, revokeGrant: () => Promise.reject(new Error(REVOKE_FAILURE)) };
    const prefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    const broken = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: failingOauth,
    });
    await expect(revokePasskeyOf({ account: broken, credentialIdPrefix: prefix, clock: systemClock })).rejects.toThrow(REVOKE_FAILURE);
    expect(await passkeyCount({ ownerId: existing.ownerId })).toBe(2);
    const working = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth,
    });
    expect(await revokePasskeyOf({ account: working, credentialIdPrefix: prefix, clock: systemClock })).toBe(PasskeyRevocation.Revoked);
    expect(await passkeyCount({ ownerId: existing.ownerId })).toBe(1);
  });

  it('revokes a grant that was signed in while the passkey was being revoked', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const oauth = oauthPort();
    const lateSessions: IssuedTokenResponse[] = [];
    const racingOauth: OAuthProviderPort = {
      ...oauth,
      listUserGrants: async (listing) => {
        const result = await oauth.listUserGrants(listing);
        if (lateSessions.length === 0) lateSessions.push(await obtainToken({ owner: added, role: AgentRole.Owner }));
        return result;
      },
    };
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: racingOauth,
    });
    const prefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    expect(await revokePasskeyOf({ account: account, credentialIdPrefix: prefix, clock: systemClock })).toBe(PasskeyRevocation.Revoked);
    expect(lateSessions).toHaveLength(1);
    const statuses = await Promise.all(
      lateSessions.map(async (late) => (await callProtocol({ token: late.access_token, method: 'tools/list', params: {} })).status),
    );
    expect(statuses).toEqual([401]);
  });

  it('cuts off every session signed in before the revocation even when the grant list lags', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const before = await obtainToken({ owner: added, role: AgentRole.Owner });
    const oauth = oauthPort();
    const laggingOauth: OAuthProviderPort = { ...oauth, listUserGrants: async () => ({ items: [], cursor: undefined }) };
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: laggingOauth,
    });
    const prefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    expect(await revokePasskeyOf({ account: account, credentialIdPrefix: prefix, clock: systemClock })).toBe(PasskeyRevocation.Revoked);
    expect((await callProtocol({ token: before.access_token, method: 'tools/list', params: {} })).status).toBe(401);
    const refreshed = await refreshToken({ clientId: before.clientId, refreshToken: before.refresh_token });
    const { access_token: refreshedAccess } = await refreshed.json<{ access_token: string }>();
    expect((await callProtocol({ token: refreshedAccess, method: 'tools/list', params: {} })).status).toBe(401);
    const after = await obtainToken({ owner: existing, role: AgentRole.Owner });
    expect((await callProtocol({ token: after.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('leaves sessions alone when the last passkey is refused', async () => {
    const owner = await createOwner();
    const session = await obtainToken({ owner, role: AgentRole.Mentor });
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: owner.ownerId,
      oauth: oauthPort(),
    });
    const prefix = owner.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    expect(await revokePasskeyOf({ account: account, credentialIdPrefix: prefix, clock: systemClock })).toBe(PasskeyRevocation.LastPasskey);
    expect((await directoryOwnerOf({ ownerId: owner.ownerId })).sessionsValidAfter).toBeNull();
    expect((await callProtocol({ token: session.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('revokes no grant when the passkey is the last one', async () => {
    const owner = await createOwner();
    const session = await obtainToken({ owner, role: AgentRole.Owner });
    const oauth = oauthPort();
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: owner.ownerId,
      oauth,
    });
    const prefix = owner.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    expect(await revokePasskeyOf({ account: account, credentialIdPrefix: prefix, clock: systemClock })).toBe(PasskeyRevocation.LastPasskey);
    expect((await callProtocol({ token: session.access_token, method: 'tools/list', params: {} })).status).toBe(200);
  });
});

describe('set_user_locale', () => {
  it('stores the canonical language tag and IANA zone and marks both as set by the owner', async () => {
    const owner = await ownerToken();
    const response = await callTool({
      token: owner.accessToken,
      name: Tool.SetUserLocale,
      args: { locale: 'en-gb', timeZone: 'Europe/London' },
    });
    expect(toolContent(response)).toEqual({ locale: 'en-GB', timeZone: 'Europe/London' });
    expect((await directoryOwnerOf({ ownerId: primaryOwner().ownerId })).userLocale).toEqual({
      locale: 'en-GB',
      localeSource: LocaleSource.OwnerSet,
      timeZone: 'Europe/London',
      timeZoneSource: LocaleSource.OwnerSet,
    });
  });

  it('is returned by status, so the command line reads the same owner values', async () => {
    const owner = await ownerToken();
    await callTool({ token: owner.accessToken, name: Tool.SetUserLocale, args: { locale: 'pt-BR', timeZone: 'America/Sao_Paulo' } });
    const status = toolContent(await callTool({ token: owner.accessToken, name: Tool.Status, args: {} })) as { userLocale: unknown };
    expect(status.userLocale).toEqual({
      locale: 'pt-BR',
      timeZone: 'America/Sao_Paulo',
      localeSource: 'owner_set',
      timeZoneSource: 'owner_set',
    });
  });

  it('refuses an unknown zone and changes nothing', async () => {
    const owner = await ownerToken();
    const response = await callTool({
      token: owner.accessToken,
      name: Tool.SetUserLocale,
      args: { locale: 'pt-BR', timeZone: 'Mars/Olympus' },
    });
    expect(toolError(response)).toBe('Choose a valid language tag and time zone');
  });
});

describe('extraction_status cross-box counts', () => {
  it('shows zero origins and edges across boxes for an owner whose brain has none', async () => {
    const owner = await ownerToken();
    const extraction = toolContent(await callTool({ token: owner.accessToken, name: Tool.ExtractionStatus, args: {} })) as {
      originsAcrossBoxes: number;
      edgesOwnedAcrossBoxes: number;
    };
    expect(extraction.originsAcrossBoxes).toBe(0);
    expect(extraction.edgesOwnedAcrossBoxes).toBe(0);
  });
});

describe('set_edge_extraction_ceiling', () => {
  it('starts every owner at personal, which status and extraction_status both show', async () => {
    const owner = await ownerToken();
    const status = toolContent(await callTool({ token: owner.accessToken, name: Tool.Status, args: {} })) as {
      edgeExtractionCeiling: string;
    };
    const extraction = toolContent(await callTool({ token: owner.accessToken, name: Tool.ExtractionStatus, args: {} })) as {
      edgeExtraction: { ceiling: string };
    };
    expect(status.edgeExtractionCeiling).toBe('personal');
    expect(extraction.edgeExtraction.ceiling).toBe('personal');
  });

  it('stores the ceiling for the owner and shows it in status and extraction_status', async () => {
    const owner = await ownerToken();
    const response = await callTool({ token: owner.accessToken, name: Tool.SetEdgeExtractionCeiling, args: { ceiling: 'secret' } });
    expect(toolContent(response)).toEqual({ ceiling: 'secret' });
    expect((await directoryOwnerOf({ ownerId: primaryOwner().ownerId })).edgeCeiling).toBe('secret');
    const status = toolContent(await callTool({ token: owner.accessToken, name: Tool.Status, args: {} })) as {
      edgeExtractionCeiling: string;
    };
    const extraction = toolContent(await callTool({ token: owner.accessToken, name: Tool.ExtractionStatus, args: {} })) as {
      edgeExtraction: { ceiling: string };
    };
    expect(status.edgeExtractionCeiling).toBe('secret');
    expect(extraction.edgeExtraction.ceiling).toBe('secret');
  });

  it('refuses a value outside the sensitivity levels and changes nothing', async () => {
    const owner = await ownerToken();
    const response = await callTool({ token: owner.accessToken, name: Tool.SetEdgeExtractionCeiling, args: { ceiling: 'top-secret' } });
    expect(toolError(response)).not.toBeNull();
    expect((await directoryOwnerOf({ ownerId: primaryOwner().ownerId })).edgeCeiling).toBe('personal');
  });
});

describe('revoke_connection order of the provider revoke and the selection delete', () => {
  it('keeps the box selection when the provider refuses the revoke, and deletes it once the revoke succeeds', async () => {
    const existing = await createOwner();
    const token = await obtainToken({ owner: existing, role: AgentRole.Owner });
    const [connection] = await connectionsOf({ token: token.access_token });
    if (connection === undefined) throw new Error('the owner has no connection');
    const stores = serverPortsOf({ env: testEnvironment }).stores;
    await stores.connectionSelections.saveSelection({
      grantId: connection.grantId,
      ownerId: existing.ownerId,
      selection: { mode: ConnectionBoxMode.Selected, boxes: [] },
      at: new Date().toISOString(),
    });
    const oauth = oauthPort();
    const failingOauth: OAuthProviderPort = { ...oauth, revokeGrant: () => Promise.reject(new Error(REVOKE_FAILURE)) };
    const refused = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: failingOauth,
    });
    await expect(revokeConnectionOf({ account: refused, grantId: connection.grantId })).rejects.toThrow(REVOKE_FAILURE);
    expect(await stores.connectionSelections.findSelection({ grantId: connection.grantId })).not.toBeNull();
    const working = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth,
    });
    expect(await revokeConnectionOf({ account: working, grantId: connection.grantId })).toBe(true);
    expect(await stores.connectionSelections.findSelection({ grantId: connection.grantId })).toBeNull();
  });
});

describe('revoke_connection over the pages of the owner grants', () => {
  it('revokes a grant that sits on a later page', async () => {
    const owner = await createOwner();
    const lateGrant: OAuthGrant = {
      id: 'grant-on-page-two',
      clientId: 'client-on-page-two',
      metadata: { role: AgentRole.Mentor },
      createdAt: 1,
    };
    const revoked: string[] = [];
    const paged: OAuthProviderPort = {
      ...oauthPort(),
      listUserGrants: async ({ cursor }) => (cursor === undefined ? { items: [], cursor: 'page-two' } : { items: [lateGrant] }),
      revokeGrant: async ({ grantId }) => {
        revoked.push(grantId);
      },
    };
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: owner.ownerId,
      oauth: paged,
    });
    expect(await revokeConnectionOf({ account, grantId: lateGrant.id })).toBe(true);
    expect(revoked).toEqual([lateGrant.id]);
  });
});

describe('revoke_passkey when the second revoke pass fails after the passkey is deleted', () => {
  it('leaves the passkey deleted, fails the call, and answers the retry as not found', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const oauth = oauthPort();
    const staleGrant: OAuthGrant = { id: 'grant-listed-twice', clientId: 'client-listed-twice', metadata: {}, createdAt: 0 };
    let revokeCalls = 0;
    const secondPassFailingOauth: OAuthProviderPort = {
      ...oauth,
      listUserGrants: async () => ({ items: [staleGrant] }),
      revokeGrant: async () => {
        revokeCalls += 1;
        if (revokeCalls > 1) throw new Error(REVOKE_FAILURE);
      },
    };
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: secondPassFailingOauth,
    });
    const prefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    await expect(revokePasskeyOf({ account: account, credentialIdPrefix: prefix, clock: systemClock })).rejects.toThrow(REVOKE_FAILURE);
    expect(revokeCalls).toBe(2);
    expect(await directoryPasskeyCountOf({ ownerId: existing.ownerId })).toBe(1);
    expect(await revokePasskeyOf({ account: account, credentialIdPrefix: prefix, clock: systemClock })).toBe(PasskeyRevocation.NotFound);
  });
});

describe('revokePasskeyOf instant', () => {
  it('hands the account the instant the clock reads when the passkey is deleted', async () => {
    const deletions: { credentialId: string; passkeyCount: number; at: string }[] = [];
    const account = {
      listPasskeyCredentialIds: async () => ['credential-one', 'credential-two'],
      listGrantPage: async () => ({ items: [], cursor: undefined }),
      deletePasskey: async (input: { credentialId: string; passkeyCount: number; at: string }) => {
        deletions.push(input);
        return true;
      },
    } as unknown as AccountCapabilityPort;
    const clock = { now: () => Date.UTC(2026, 11, 26, 7, 30) };
    const outcome = await revokePasskeyOf({ account, credentialIdPrefix: 'credential-one', clock });
    expect(outcome).toBe(PasskeyRevocation.Revoked);
    expect(deletions).toEqual([{ credentialId: 'credential-one', passkeyCount: 2, at: '2026-12-26T07:30:00.000Z' }]);
  });
});
