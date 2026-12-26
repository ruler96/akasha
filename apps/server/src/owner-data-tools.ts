import { AuditedTable, factIndexText, FactStatus, invalidateChunkCache, Tool, boxScopeOf } from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { DESTRUCTIVE_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { OWNER_CORRECTION_ORIGIN, STATEMENT_MAX_LENGTH } from './constants';
import { type RoleContext } from './types/context.types';
import { simpleResult } from './envelope';
import { identifierSchema } from './schemas';
import { instantOf } from './time';

const FACT_CORRECTED_DETAIL = 'fact corrected';

type OwnerDataToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'clock'
  | 'database'
  | 'edgeJobs'
  | 'entityRepository'
  | 'graphRepository'
  | 'roleReadModel'
  | 'scope'
  | 'splitRepository'
  | 'unitOfWork'
  | 'vectorCache'
>;

export function registerOwnerDataTools({ server, context }: { server: ToolServer; context: OwnerDataToolsContext }): void {
  const {
    database,
    scope,
    vectorCache,
    roleReadModel,
    auditLog,
    edgeJobs,
    entityRepository,
    graphRepository,
    splitRepository,
    unitOfWork,
  } = context;
  const { role } = scope;

  server.registerTool(
    Tool.Forget,
    {
      description: 'Deletes a source and everything derived from it (facts, commitments, excerpts, queue). Owner only.',
      inputSchema: z.object({ sourceId: identifierSchema }),
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ sourceId }) => {
      const source = await roleReadModel.source({ boxScope: boxScopeOf({ scope }), sourceId });
      if (source === null) throw new Error('Source not found in this scope');
      const descendantIds = await splitRepository.descendantIds({ sourceId });
      const forgottenIds = [...descendantIds.reverse(), sourceId];
      await unitOfWork.commit({
        operations: [
          ...forgottenIds.map((forgottenId) => edgeJobs.deleteForSourceOperation({ sourceId: forgottenId })),
          ...forgottenIds.map((forgottenId) => graphRepository.forgetSourceOperation({ sourceId: forgottenId })),
          auditLog.auditOperation({
            entry: {
              role,
              action: Tool.Forget,
              table: AuditedTable.Sources,
              target: sourceId,
              detail: source.mediaType,
              domain: source.domain,
              sensitivity: source.sensitivity,
              boxId: source.boxId,
              at: instantOf({ clock: context.clock }),
            },
          }),
        ],
      });
      invalidateChunkCache({ cache: vectorCache });
      return simpleResult({ content: { sourceId, forgotten: true } });
    },
  );

  server.registerTool(
    Tool.CorrectFact,
    {
      description: 'Replaces an accepted, current fact with a new value from a date. The old fact keeps its validity closed. Owner only.',
      inputSchema: z.object({
        factId: z.number().int().positive(),
        newObject: z.string().min(1).max(STATEMENT_MAX_LENGTH),
        validFrom: z.iso.date(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ factId, newObject, validFrom }) => {
      const fact = await roleReadModel.fact({ boxScope: boxScopeOf({ scope }), factId });
      if (fact === null) throw new Error('Fact not found in this scope');
      if (fact.status !== FactStatus.Accepted || fact.validTo !== null || fact.supersededBy !== null) {
        throw new Error('Only accepted, current facts can be corrected');
      }
      if (validFrom <= fact.validFrom) throw new Error('The correction must start after the old fact');
      const subjectName = await entityRepository.canonicalNameIn({ entityId: fact.entityId, boxId: fact.boxId });
      if (subjectName === null) throw new Error(`Entity does not exist: ${fact.entityId}`);
      await unitOfWork.commit({
        operations: [
          graphRepository.correctFactOperation({
            oldFactId: factId,
            entityId: fact.entityId,
            predicate: fact.predicate,
            newObject,
            validFrom,
            sourceId: fact.sourceId,
            domain: fact.domain,
            sensitivity: fact.sensitivity,
            boxId: fact.boxId,
            indexText: factIndexText({ subjectName, predicate: fact.predicate, object: newObject }),
            originModel: OWNER_CORRECTION_ORIGIN,
            status: FactStatus.Accepted,
          }),
          auditLog.auditOperation({
            entry: {
              role,
              action: Tool.CorrectFact,
              table: AuditedTable.Facts,
              target: String(factId),
              detail: FACT_CORRECTED_DETAIL,
              domain: fact.domain,
              sensitivity: fact.sensitivity,
              boxId: fact.boxId,
              at: instantOf({ clock: context.clock }),
            },
          }),
        ],
      });
      return simpleResult({ content: { oldFactId: factId, effectiveFrom: validFrom } });
    },
  );

  server.registerTool(
    Tool.ReviewFact,
    {
      description: "Accepts or rejects a proposed fact within the role's scope.",
      inputSchema: z.object({
        factId: z.number().int().positive(),
        verdict: z.enum([FactStatus.Accepted, FactStatus.Rejected]),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ factId, verdict }) => {
      const fact = await roleReadModel.fact({ boxScope: boxScopeOf({ scope }), factId });
      if (fact === null) throw new Error('Fact not found in this scope');
      if (fact.status !== FactStatus.Proposed) throw new Error('Only proposed facts can be reviewed');
      await unitOfWork.commit({
        operations: [
          graphRepository.reviewFactOperation({ factId, status: verdict }),
          auditLog.auditOperation({
            entry: {
              role,
              action: Tool.ReviewFact,
              table: AuditedTable.Facts,
              target: String(factId),
              detail: verdict,
              domain: fact.domain,
              sensitivity: fact.sensitivity,
              boxId: fact.boxId,
              at: instantOf({ clock: context.clock }),
            },
          }),
        ],
      });
      return simpleResult({ content: { factId, status: verdict } });
    },
  );
}
