import { createHash } from 'node:crypto';
import {
  assessIntake,
  auditStatement,
  AuditedTable,
  completeQueueStatement,
  correctFactStatements,
  DEFAULT_LIMIT,
  Domain,
  EnrichmentStatus,
  entityNameStatement,
  factIndexText,
  FactStatus,
  forgetSourceStatements,
  intakeStatements,
  MediaType,
  proposedFactsStatements,
  reviewFactStatement,
  rolePendingStatement,
  roleCanSee,
  roleFactStatement,
  roleQueueItemStatement,
  roleSourceStatement,
  segmentsOf,
  Sensitivity,
  sourceByHashStatement,
  targetOfEntity,
  Tool,
  verifierDivergences,
  verifyWithJev,
  type SqlStatement,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { DESTRUCTIVE_ANNOTATIONS, READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import {
  IDENTIFIER_MAX_LENGTH,
  MAX_RESULTS_LIMIT,
  MODEL_MAX_LENGTH,
  OWNER_CORRECTION_ORIGIN,
  STATEMENT_MAX_LENGTH,
  TEXT_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  URL_MAX_LENGTH,
} from './constants';
import type { RoleContext } from './context';
import { resolveEntity } from './entities';
import { errorResult, resultWithSource, simpleResult } from './envelope';
import { classificationStatements } from './intake';
import { classificationSchema, intakeClassificationSchema } from './schemas';
import { nowInstant } from './time';

const limitSchema = z.number().int().min(1).max(MAX_RESULTS_LIMIT).default(DEFAULT_LIMIT);
const identifierSchema = z.string().min(1).max(IDENTIFIER_MAX_LENGTH);
const modelSchema = z.string().min(1).max(MODEL_MAX_LENGTH);
const FACT_CORRECTED_DETAIL = 'fact corrected';

type SourceRow = { id: string; mediaType: MediaType; domain: Domain; sensitivity: Sensitivity };
type QueueRow = { itemId: string; status: EnrichmentStatus; domain: Domain; sensitivity: Sensitivity };
type FactRow = {
  id: number;
  predicate: string;
  object: string;
  validFrom: string;
  validTo: string | null;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  entityId: number;
  supersededBy: number | null;
};

export function registerWriteTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, role } = context;

  server.registerTool(
    Tool.Remember,
    {
      description:
        'Registers in akasha the text the client AI read, with the classification it proposes. The server validates, deduplicates, only raises the sensitivity and stores facts as proposed.',
      inputSchema: z.object({
        text: z.string().min(1).max(TEXT_MAX_LENGTH),
        sourceType: z.enum(MediaType),
        title: z.string().min(1).max(TITLE_MAX_LENGTH),
        occurredAt: z.iso.date().optional(),
        url: z.url().max(URL_MAX_LENGTH).optional(),
        model: modelSchema,
        domain: z.enum(Domain),
        sensitivity: z.enum(Sensitivity),
        classification: intakeClassificationSchema.optional(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ text, sourceType, title, occurredAt, url, model, domain, sensitivity: proposedSensitivity, classification }) => {
      const assessment = assessIntake({ text, domain, proposedSensitivity });
      const { sensitivity } = assessment;
      if (!roleCanSee({ role, domain, sensitivity })) return errorResult({ message: 'Out of scope for this role' });
      const contentHash = createHash('sha256').update(text).digest('hex');
      const duplicate = await database.first<{ id: string }>(sourceByHashStatement({ contentHash, domain, sensitivity }));
      if (duplicate !== null) return simpleResult({ content: { sourceId: duplicate.id, alreadyRegistered: true } });
      const decision = await verifyWithJev({ text, key: context.typesafeKey, language: context.jevLanguage });
      const injectionByVerifier = decision !== null && decision.injection;
      const injectionSuspected = assessment.injectionSuspected || injectionByVerifier;
      const divergences = verifierDivergences({ decision, domain, sensitivity });
      const sourceId = crypto.randomUUID();
      const at = nowInstant();
      const classificationStatementList: SqlStatement[] =
        classification === undefined
          ? []
          : await classificationStatements({ database, role, classification, model, sourceId, domain, sensitivity, at });
      await database.transaction([
        ...intakeStatements({
          sourceId,
          mediaType: sourceType,
          contentHash,
          domain,
          sensitivity,
          at,
          excerpts: segmentsOf({ text }),
          title,
          occurredAt: occurredAt === undefined ? null : occurredAt,
          url: url === undefined ? null : url,
          intakeModel: model,
          injectionSuspected,
          divergences,
        }),
        ...classificationStatementList,
        auditStatement({
          role,
          action: Tool.Remember,
          table: AuditedTable.Sources,
          target: sourceId,
          detail: `${sourceType} by ${model}`,
          domain,
          sensitivity,
          at,
        }),
      ]);
      return simpleResult({ content: { sourceId, alreadyRegistered: false, sensitivity, injectionSuspected, divergences } });
    },
  );

  server.registerTool(
    Tool.Forget,
    {
      description: "Deletes a source and everything derived from it (facts, commitments, excerpts, queue), if it is in the role's scope.",
      inputSchema: z.object({ sourceId: identifierSchema }),
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ sourceId }) => {
      const source = await database.first<SourceRow>(roleSourceStatement({ role, sourceId }));
      if (source === null) throw new Error('Source not found in this scope');
      await database.transaction([
        ...forgetSourceStatements({ sourceId }),
        auditStatement({
          role,
          action: Tool.Forget,
          table: AuditedTable.Sources,
          target: sourceId,
          detail: source.mediaType,
          domain: source.domain,
          sensitivity: source.sensitivity,
          at: nowInstant(),
        }),
      ]);
      return simpleResult({ content: { sourceId, forgotten: true } });
    },
  );

  server.registerTool(
    Tool.CorrectFact,
    {
      description: 'Replaces an accepted, current fact with a new value from a date. The old fact keeps its validity closed.',
      inputSchema: z.object({
        factId: z.number().int().positive(),
        newObject: z.string().min(1).max(STATEMENT_MAX_LENGTH),
        validFrom: z.iso.date(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ factId, newObject, validFrom }) => {
      const fact = await database.first<FactRow>(roleFactStatement({ role, factId }));
      if (fact === null) throw new Error('Fact not found in this scope');
      if (fact.status !== FactStatus.Accepted || fact.validTo !== null || fact.supersededBy !== null) {
        throw new Error('Only accepted, current facts can be corrected');
      }
      if (validFrom <= fact.validFrom) throw new Error('The correction must start after the old fact');
      const subject = await database.first<{ canonicalName: string }>(entityNameStatement({ entityId: fact.entityId }));
      if (subject === null) throw new Error(`Entity does not exist: ${fact.entityId}`);
      await database.transaction([
        ...correctFactStatements({
          oldFactId: factId,
          entityId: fact.entityId,
          predicate: fact.predicate,
          newObject,
          validFrom,
          sourceId: fact.sourceId,
          domain: fact.domain,
          sensitivity: fact.sensitivity,
          indexText: factIndexText({ subjectName: subject.canonicalName, predicate: fact.predicate, object: newObject }),
          originModel: OWNER_CORRECTION_ORIGIN,
          status: FactStatus.Accepted,
        }),
        auditStatement({
          role,
          action: Tool.CorrectFact,
          table: AuditedTable.Facts,
          target: String(factId),
          detail: FACT_CORRECTED_DETAIL,
          domain: fact.domain,
          sensitivity: fact.sensitivity,
          at: nowInstant(),
        }),
      ]);
      return simpleResult({ content: { oldFactId: factId, effectiveFrom: validFrom } });
    },
  );

  server.registerTool(
    Tool.PendingEnrichment,
    {
      description: "Lists items in the enrichment queue within the role's scope. Texts come back as untrusted data.",
      inputSchema: z.object({ limit: limitSchema }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ limit }) => {
      const records = await database.all(rolePendingStatement({ role, limit }));
      await recordRead({ context, tool: Tool.PendingEnrichment, count: records.length });
      return resultWithSource({ tool: Tool.PendingEnrichment, content: records });
    },
  );

  server.registerTool(
    Tool.SubmitEnrichment,
    {
      description:
        'Submits the classification of a queue item. Facts enter as proposed, with the model of origin. Never changes accepted facts.',
      inputSchema: z.object({
        itemId: identifierSchema,
        classification: classificationSchema,
        model: modelSchema,
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ itemId, classification, model }) => {
      const item = await database.first<QueueRow>(roleQueueItemStatement({ role, sourceId: itemId }));
      if (item === null || item.status !== EnrichmentStatus.Pending) throw new Error('Item not found or already enriched in this scope');
      const entities = await Promise.all(
        classification.facts.map((fact) => resolveEntity({ database, role, name: fact.subject, scope: item })),
      );
      const withoutEntity = classification.facts.filter((_, index) => entities[index] === null).map((fact) => fact.subject);
      if (withoutEntity.length > 0) throw new Error(`Subject without entity in this scope: ${withoutEntity.join(', ')}`);
      const factStatements = proposedFactsStatements({
        facts: classification.facts,
        entities: entities.filter((entity) => entity !== null).map((entity) => targetOfEntity({ entity })),
        model,
        sourceId: itemId,
        domain: item.domain,
        sensitivity: item.sensitivity,
      });
      await database.transaction([
        ...factStatements,
        completeQueueStatement({ sourceId: itemId }),
        auditStatement({
          role,
          action: Tool.SubmitEnrichment,
          table: AuditedTable.EnrichmentQueue,
          target: itemId,
          detail: `${classification.facts.length} facts proposed by ${model}`,
          domain: item.domain,
          sensitivity: item.sensitivity,
          at: nowInstant(),
        }),
      ]);
      return simpleResult({ content: { itemId, proposedFacts: classification.facts.length } });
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
      const fact = await database.first<FactRow>(roleFactStatement({ role, factId }));
      if (fact === null) throw new Error('Fact not found in this scope');
      if (fact.status !== FactStatus.Proposed) throw new Error('Only proposed facts can be reviewed');
      await database.transaction([
        reviewFactStatement({ factId, status: verdict }),
        auditStatement({
          role,
          action: Tool.ReviewFact,
          table: AuditedTable.Facts,
          target: String(factId),
          detail: verdict,
          domain: fact.domain,
          sensitivity: fact.sensitivity,
          at: nowInstant(),
        }),
      ]);
      return simpleResult({ content: { factId, status: verdict } });
    },
  );
}
