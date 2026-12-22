import { AuditedTable, edgeByIdStatement, entityScopeStatement, FactStatus, Tool, type Domain, type Sensitivity } from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { nowInstant } from './time';

const IDENTITY_LINKED_DETAIL = 'identity linked';
const SAME_ENTITY_MESSAGE = 'Choose two different entities';
const ENTITY_NOT_FOUND_MESSAGE = 'Entity not found';
const SAME_BOX_MESSAGE = 'Entities in the same box cannot be linked; merge them instead';
const RELATIONSHIP_NOT_FOUND_MESSAGE = 'Relationship not found in this scope';
const ONLY_PROPOSED_MESSAGE = 'Only proposed relationships can be reviewed';

type EdgeStatusRow = { id: number; status: FactStatus; domain: Domain; sensitivity: Sensitivity; boxId: number };
type EntityBoxRow = { canonicalName: string; domain: Domain; sensitivity: Sensitivity; boxId: number };

export function registerOwnerRelationshipTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope, auditLog, graphRepository, unitOfWork } = context;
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
      const edge = await database.first<EdgeStatusRow>(edgeByIdStatement({ edgeId, scope }));
      if (edge === null) return errorResult({ message: RELATIONSHIP_NOT_FOUND_MESSAGE });
      if (edge.status !== FactStatus.Proposed) return errorResult({ message: ONLY_PROPOSED_MESSAGE });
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
              at: nowInstant(),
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
      const first = await database.first<EntityBoxRow>(entityScopeStatement({ entityId: entityAId }));
      const second = await database.first<EntityBoxRow>(entityScopeStatement({ entityId: entityBId }));
      if (first === null || second === null) return errorResult({ message: ENTITY_NOT_FOUND_MESSAGE });
      if (first.boxId === second.boxId) return errorResult({ message: SAME_BOX_MESSAGE });
      const at = nowInstant();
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
