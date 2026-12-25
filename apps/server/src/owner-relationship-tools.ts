import { AuditedTable, boxScopeOf, FactStatus, ReviewOrigin, Tool, type Domain, type Sensitivity } from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { type RoleContext } from './types/context.types';
import { errorResult, simpleResult } from './envelope';
import { instantOf } from './time';

const IDENTITY_LINKED_DETAIL = 'identity linked';
const SAME_ENTITY_MESSAGE = 'Choose two different entities';
const ENTITY_NOT_FOUND_MESSAGE = 'Entity not found';
const SAME_BOX_MESSAGE = 'Entities in the same box cannot be linked; merge them instead';
const RELATIONSHIP_NOT_FOUND_MESSAGE = 'Relationship not found in this scope';
const ONLY_PROPOSED_MESSAGE = 'Only proposed or automatically accepted relationships can be reviewed';

type OwnerRelationshipToolsContext = Pick<
  RoleContext,
  'auditLog' | 'clock' | 'database' | 'entityRepository' | 'graphReadModel' | 'graphRepository' | 'scope' | 'unitOfWork'
>;

export function registerOwnerRelationshipTools({ server, context }: { server: ToolServer; context: OwnerRelationshipToolsContext }): void {
  const { database, scope, auditLog, entityRepository, graphRepository, unitOfWork } = context;
  const { role } = scope;

  server.registerTool(
    Tool.ReviewRelationship,
    {
      description: 'Accepts or rejects a proposed relationship. Only accepted relationships are read by the other tools. Owner only.',
      inputSchema: z.object({
        edgeId: z.number().int().positive(),
        verdict: z.enum([FactStatus.Accepted, FactStatus.Rejected]),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ edgeId, verdict }) => {
      const edge = await context.graphReadModel.edgeAccess({ edgeId, boxScope: boxScopeOf({ scope }) });
      if (edge === null) return errorResult({ message: RELATIONSHIP_NOT_FOUND_MESSAGE });
      const isReviewable =
        edge.status === FactStatus.Proposed || (edge.status === FactStatus.Accepted && edge.reviewOrigin === ReviewOrigin.Automatic);
      if (!isReviewable) return errorResult({ message: ONLY_PROPOSED_MESSAGE });
      await unitOfWork.commit({
        operations: [
          graphRepository.reviewEdgeOperation({ edgeId, status: verdict }),
          auditLog.auditOperation({
            entry: {
              role,
              action: Tool.ReviewRelationship,
              table: AuditedTable.Edges,
              target: String(edgeId),
              detail: verdict,
              domain: edge.domain,
              sensitivity: edge.sensitivity,
              boxId: edge.boxId,
              at: instantOf({ clock: context.clock }),
            },
          }),
        ],
      });
      return simpleResult({ content: { edgeId, status: verdict } });
    },
  );

  server.registerTool(
    Tool.LinkIdentity,
    {
      description:
        'Confirms that two entities in different boxes are the same real person. A reader sees the link only when it sees both boxes. Owner only.',
      inputSchema: z.object({ entityAId: z.number().int().positive(), entityBId: z.number().int().positive() }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ entityAId, entityBId }) => {
      if (entityAId === entityBId) return errorResult({ message: SAME_ENTITY_MESSAGE });
      const first = await entityRepository.entityScope({ entityId: entityAId });
      const second = await entityRepository.entityScope({ entityId: entityBId });
      if (first === null || second === null) return errorResult({ message: ENTITY_NOT_FOUND_MESSAGE });
      if (first.boxId === second.boxId) return errorResult({ message: SAME_BOX_MESSAGE });
      const at = instantOf({ clock: context.clock });
      await unitOfWork.commit({
        operations: [
          graphRepository.linkIdentityOperation({ entityAId, entityBId, at }),
          auditLog.auditOperation({
            entry: {
              role,
              action: Tool.LinkIdentity,
              table: AuditedTable.IdentityLinks,
              target: `${entityAId}~${entityBId}`,
              detail: IDENTITY_LINKED_DETAIL,
              domain: first.domain,
              sensitivity: first.sensitivity,
              boxId: first.boxId,
              at,
            },
          }),
        ],
      });
      return simpleResult({ content: { entityAId, entityBId, linked: true } });
    },
  );
}
