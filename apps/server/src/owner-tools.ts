import {
  AuditedTable,
  boxScopeOf,
  canonicalLocaleOf,
  canonicalTimeZoneOf,
  ChunkKind,
  RelationshipReview,
  Sensitivity,
  Tool,
  type Domain,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { PasskeyRevocation } from './capabilities';
import { type AccountCapabilityPort } from './types/capabilities.types';
import { DESTRUCTIVE_ANNOTATIONS, READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { CREDENTIAL_ID_PREFIX_LENGTH, IDENTIFIER_MAX_LENGTH, RELATIONSHIP_BACKFILL_INCOMPLETE_MESSAGE } from './constants';
import { type RoleContext } from './types/context.types';
import { errorResult, resultWithSource, simpleResult } from './envelope';
import { instantOf } from './time';
import { acceptProposedRelationships } from './relationship-review';
import { connectionsWithClientNamesOf } from './grants';

const ENTITIES_MERGED_DETAIL = 'entities merged';
const DIFFERENT_BOX_MESSAGE = 'Entities in different boxes cannot be merged';
const SAME_ENTITY_MESSAGE = 'Choose two different entities';
const ENTITY_NOT_FOUND_MESSAGE = 'Entity not found';
const CONNECTION_NOT_FOUND_MESSAGE = 'Connection not found';
const PASSKEY_NOT_FOUND_MESSAGE = 'Passkey not found';
const LAST_PASSKEY_MESSAGE = 'The last passkey cannot be revoked';
const INVALID_LOCALE_MESSAGE = 'Choose a valid language tag and time zone';

const PASSKEY_REVOCATION_MESSAGES: Record<Exclude<PasskeyRevocation, PasskeyRevocation.Revoked>, string> = {
  [PasskeyRevocation.NotFound]: PASSKEY_NOT_FOUND_MESSAGE,
  [PasskeyRevocation.LastPasskey]: LAST_PASSKEY_MESSAGE,
};

type OwnerToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'clock'
  | 'database'
  | 'entityRepository'
  | 'graphRepository'
  | 'edgeOriginRepository'
  | 'scope'
  | 'graphReadModel'
  | 'storeOwnerEdgeCeiling'
  | 'storeOwnerRelationshipReview'
  | 'storeOwnerIgnoredChunkKinds'
  | 'unitOfWork'
>;

const SOLE_PASSKEY_COUNT = 1;

async function revokeGrantWithBoxesOf({ account, grantId }: { account: AccountCapabilityPort; grantId: string }): Promise<void> {
  await account.revokeGrant({ grantId });
  await account.deleteSelection({ grantId });
}

async function revokeAllGrantsOf({ account, cursor }: { account: AccountCapabilityPort; cursor: string | undefined }): Promise<void> {
  const page = await account.listGrantPage({ cursor });
  await Promise.all(page.grantIds.map((grantId) => revokeGrantWithBoxesOf({ account, grantId })));
  if (page.cursor === undefined) return;
  await revokeAllGrantsOf({ account, cursor: page.cursor });
}

export async function revokeConnectionOf({ account, grantId }: { account: AccountCapabilityPort; grantId: string }): Promise<boolean> {
  const { grantIds } = await account.listGrantPage({ cursor: undefined });
  if (!grantIds.includes(grantId)) return false;
  await revokeGrantWithBoxesOf({ account, grantId });
  return true;
}

export async function revokePasskeyOf({
  account,
  credentialIdPrefix,
}: {
  account: AccountCapabilityPort;
  credentialIdPrefix: string;
}): Promise<PasskeyRevocation> {
  const credentialIds = await account.listPasskeyCredentialIds();
  const matches = credentialIds.filter((credentialId) => credentialId.startsWith(credentialIdPrefix));
  const [match] = matches;
  if (match === undefined || matches.length > 1) return PasskeyRevocation.NotFound;
  if (credentialIds.length === SOLE_PASSKEY_COUNT) return PasskeyRevocation.LastPasskey;
  await revokeAllGrantsOf({ account, cursor: undefined });
  const isDeleted = await account.deletePasskey({ credentialId: match });
  if (!isDeleted) return PasskeyRevocation.LastPasskey;
  await revokeAllGrantsOf({ account, cursor: undefined });
  return PasskeyRevocation.Revoked;
}

export function registerOwnerTools({
  server,
  context,
  account,
}: {
  server: ToolServer;
  context: OwnerToolsContext;
  account: AccountCapabilityPort;
}): void {
  const { database, scope, auditLog, entityRepository, graphRepository, unitOfWork } = context;
  const { role } = scope;

  server.registerTool(
    Tool.MergeEntities,
    {
      description:
        'Moves the aliases, facts, commitments, evidence and edges of one entity into another and deletes the first. Owner only.',
      inputSchema: z.object({ fromEntityId: z.number().int().positive(), intoEntityId: z.number().int().positive() }),
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ fromEntityId, intoEntityId }) => {
      if (fromEntityId === intoEntityId) return errorResult({ message: SAME_ENTITY_MESSAGE });
      const from = await entityRepository.entityScope({ entityId: fromEntityId });
      const into = await entityRepository.entityScope({ entityId: intoEntityId });
      if (from === null || into === null) return errorResult({ message: ENTITY_NOT_FOUND_MESSAGE });
      const isSameBox = from.boxId === into.boxId;
      if (!isSameBox) return errorResult({ message: DIFFERENT_BOX_MESSAGE });
      await unitOfWork.commit({
        operations: [
          entityRepository.mergeEntitiesOperation({ fromEntityId, intoEntityId, at: instantOf({ clock: context.clock }) }),
          auditLog.auditOperation({
            entry: {
              role,
              action: Tool.MergeEntities,
              table: AuditedTable.Entities,
              target: `${fromEntityId}->${intoEntityId}`,
              detail: ENTITIES_MERGED_DETAIL,
              domain: into.domain,
              sensitivity: into.sensitivity,
              boxId: into.boxId,
              at: instantOf({ clock: context.clock }),
            },
          }),
        ],
      });
      return simpleResult({ content: { fromEntityId, intoEntityId, merged: true } });
    },
  );

  server.registerTool(
    Tool.ListConnections,
    {
      description:
        'Lists the apps connected to this akasha: name (self-declared), client id, where access is sent, role and creation date. Owner only.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => resultWithSource({ tool: Tool.ListConnections, content: await connectionsWithClientNamesOf({ account }) }),
  );

  server.registerTool(
    Tool.RevokeConnection,
    {
      description: 'Revokes a connection by grant id: its tokens stop working. Owner only.',
      inputSchema: z.object({ grantId: z.string().min(1).max(IDENTIFIER_MAX_LENGTH) }),
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ grantId }) => {
      const isRevoked = await revokeConnectionOf({ account, grantId });
      if (!isRevoked) return errorResult({ message: CONNECTION_NOT_FOUND_MESSAGE });
      return simpleResult({ content: { grantId, revoked: true } });
    },
  );

  server.registerTool(
    Tool.ListPasskeys,
    {
      description: 'Lists the passkeys that open this akasha: credential id prefix, creation and last use. Owner only.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => simpleResult({ content: await account.listPasskeys() }),
  );

  server.registerTool(
    Tool.SetUserLocale,
    {
      description: 'Sets the language tag and IANA time zone of this owner, used for dates and output. Owner only.',
      inputSchema: z.object({ locale: z.string().min(1), timeZone: z.string().min(1) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ locale, timeZone }) => {
      const canonicalLocale = canonicalLocaleOf({ candidate: locale });
      const canonicalTimeZone = canonicalTimeZoneOf({ candidate: timeZone });
      if (canonicalLocale === null || canonicalTimeZone === null) return errorResult({ message: INVALID_LOCALE_MESSAGE });
      await account.setUserLocale({ locale: canonicalLocale, timeZone: canonicalTimeZone });
      return simpleResult({ content: { locale: canonicalLocale, timeZone: canonicalTimeZone } });
    },
  );

  server.registerTool(
    Tool.SetEdgeExtractionCeiling,
    {
      description:
        'Sets the highest sensitivity of the sources whose edges are extracted: public, personal, intimate or secret. Sources above it get no edges. Owner only.',
      inputSchema: z.object({ ceiling: z.enum(Sensitivity) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ ceiling }) => {
      await account.setEdgeExtractionCeiling({ ceiling });
      await context.storeOwnerEdgeCeiling({ ceiling });
      return simpleResult({ content: { ceiling } });
    },
  );

  server.registerTool(
    Tool.SetRelationshipReview,
    {
      description:
        'Sets how new relationships are accepted. owner_reviews keeps them proposed until you review them. accept_automatically accepts them at once and marks them as not reviewed by the owner; switching to it also accepts the proposed ones now. Owner only.',
      inputSchema: z.object({ mode: z.enum(RelationshipReview) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mode }) => {
      await account.setRelationshipReview({ mode });
      await context.storeOwnerRelationshipReview({ mode });
      let acceptedCount = 0;
      if (mode === RelationshipReview.AcceptAutomatically) {
        try {
          acceptedCount = await acceptProposedRelationships({
            graphReadModel: context.graphReadModel,
            graphRepository,
            unitOfWork,
            boxScope: boxScopeOf({ scope }),
          });
        } catch {
          return errorResult({ message: RELATIONSHIP_BACKFILL_INCOMPLETE_MESSAGE });
        }
      }
      return simpleResult({ content: { mode, acceptedCount } });
    },
  );

  server.registerTool(
    Tool.SetIgnoredChunkKinds,
    {
      description:
        'Sets the chunk kinds whose edges are hidden from neighbors, path, relationship_timeline and the proposal counts: any of conversation, personal-note, legal, financial, code, template, technical-spec, agent-prompt, manipulation-attempt, other, unjudged. Hidden edges are kept and come back when the kind is no longer ignored. Owner only.',
      inputSchema: z.object({ kinds: z.array(z.enum(ChunkKind)) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ kinds }) => {
      const ignoredKinds = [...new Set(kinds)];
      await account.setIgnoredChunkKinds({ ignoredKinds });
      await context.storeOwnerIgnoredChunkKinds({ ignoredKinds });
      return simpleResult({ content: { ignoredKinds } });
    },
  );

  server.registerTool(
    Tool.RevokePasskey,
    {
      description: 'Deletes one passkey by its credential id prefix. The last passkey cannot be revoked. Owner only.',
      inputSchema: z.object({ credentialIdPrefix: z.string().min(CREDENTIAL_ID_PREFIX_LENGTH).max(IDENTIFIER_MAX_LENGTH) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ credentialIdPrefix }) => {
      const outcome = await revokePasskeyOf({ account, credentialIdPrefix });
      if (outcome !== PasskeyRevocation.Revoked) return errorResult({ message: PASSKEY_REVOCATION_MESSAGES[outcome] });
      return simpleResult({ content: { credentialIdPrefix, revoked: true } });
    },
  );
}
