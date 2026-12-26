import {
  AuditedTable,
  IMPORT_BATCH_MAX_BYTES,
  IMPORT_BATCH_MAX_ITEMS,
  IMPORT_DUPLICATE_REASON,
  importBatchBytes,
  ImportOutcome,
  type LinkableMedia,
  refusedMediaOf,
  type RefusedMedia,
  Tool,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  type AcceptSelection,
  type CurrentSource,
  type ProposedBySource,
  importItemSchema,
  type ImportItem,
  boxScopeOf,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { ACCEPT_SOURCE_IDS_MAX_COUNT, STORAGE_ERROR_MESSAGE } from './constants';
import { type RoleContext } from './types/context.types';
import { errorResult, simpleResult } from './envelope';
import { identifierSchema } from './schemas';
import { sha256Hex } from './sha256-hex';
import { chooseBox, ingestSource, IntakeStatus } from './source-intake';
import { instantOf } from './time';

type ImportResult = {
  index: number;
  externalReference: string | null;
  outcome: ImportOutcome;
  sourceId: string | null;
  reason: string | null;
  suggestedBox: string | null;
  refusedMedia: RefusedMedia[];
};
type ItemVerdict = Pick<ImportResult, 'outcome' | 'sourceId' | 'reason' | 'refusedMedia'> & Partial<Pick<ImportResult, 'suggestedBox'>>;

const UNCHANGED_REASON = 'Same external reference and same content';
const BATCH_TOO_LARGE_MESSAGE = `The items exceed ${IMPORT_BATCH_MAX_BYTES} bytes; send fewer items per call`;
const SELECTION_REQUIRED_MESSAGE = 'Pass sourceIds or externalReferencePrefix';
const FACTS_ACCEPTED_DETAIL = 'proposed facts and relationships accepted';
const IMPORT_FAILED_LOG = 'Import item failed';

const referenceSchema = z.object({ externalReference: z.string() });

function failed({
  reason,
  suggestedBox = null,
  refusedMedia = [],
}: {
  reason: string;
  suggestedBox?: string | null;
  refusedMedia?: RefusedMedia[];
}): ItemVerdict {
  return { outcome: ImportOutcome.Error, sourceId: null, reason, suggestedBox, refusedMedia };
}

// NB ADR 0028: an import with nothing to classify stays in the enrichment queue; only a classification that carries content completes it.
function carriesClassification({ item }: { item: ImportItem }): boolean {
  return [item.people, item.facts, item.dates, item.commitments, item.relationships].some((list) => list.length > 0);
}

function issuesOf({ error }: { error: z.ZodError }): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

type OwnerImportToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clock'
  | 'database'
  | 'edgeJobs'
  | 'edgeJobIdentity'
  | 'entityRepository'
  | 'unifiedEntityRepository'
  | 'graphRepository'
  | 'edgeOriginRepository'
  | 'importRepository'
  | 'intakeRepository'
  | 'ownerLanguage'
  | 'sourceVerifier'
  | 'mediaJobRepository'
  | 'ownerEdgeCeiling'
  | 'random'
  | 'scheduleMediaExtraction'
  | 'scheduleSourceVectors'
  | 'scope'
  | 'unitOfWork'
  | 'verificationRepository'
>;

export function registerOwnerImportTools({ server, context }: { server: ToolServer; context: OwnerImportToolsContext }): void {
  const { database, scope } = context;

  async function importItem({ item }: { item: ImportItem }): Promise<ItemVerdict> {
    const { box, message } = await chooseBox({ boxRepository: context.boxRepository, scope: context.scope, slug: item.box });
    if (box === null) return failed({ reason: message });
    const { externalReference } = item;
    const existing = await context.importRepository.currentSourceByReference({ boxId: box.id, externalReference });
    const isUnchanged = existing !== null && existing.contentHash === (await sha256Hex({ text: item.text }));
    if (isUnchanged) return { outcome: ImportOutcome.Skipped, sourceId: existing.id, reason: UNCHANGED_REASON, refusedMedia: [] };
    const registered = item.media.length === 0 ? [] : await context.mediaJobRepository.registeredMedia({ sha256s: item.media });
    const registeredHashes = registered.map((row) => row.sha256);
    const missingMedia = item.media.filter((sha256) => !registeredHashes.includes(sha256));
    if (missingMedia.length > 0) return failed({ reason: `Media not uploaded: ${missingMedia.join(', ')}` });
    const refusedMedia = refusedMediaOf({ media: registered });
    const hasText = item.text.trim().length > 0;
    if (!hasText && refusedMedia.length > 0) return failed({ reason: refusedMedia.map(({ reason }) => reason).join('; '), refusedMedia });
    const supportedMedia = item.media.filter((sha256) => !refusedMedia.some((refused) => refused.sha256 === sha256));
    const outcome = await ingestSource({
      context,
      tool: Tool.ImportSources,
      box,
      text: item.text,
      sourceType: item.sourceType,
      title: item.title,
      occurredAt: item.originalDate,
      url: item.url === undefined ? null : item.url,
      model: item.model,
      proposedSensitivity: box.sensitivity,
      classification: carriesClassification({ item }) ? item : null,
      provenance: {
        originalDate: item.originalDate,
        externalReference,
        supersedes: existing === null ? null : existing.id,
        media: supportedMedia,
      },
      shouldVerify: item.verify === true,
    });
    if (outcome.status === IntakeStatus.Rejected)
      return failed({ reason: outcome.message, suggestedBox: outcome.suggestedBox, refusedMedia });
    if (outcome.status === IntakeStatus.Duplicate)
      return { outcome: ImportOutcome.Skipped, sourceId: outcome.sourceId, reason: IMPORT_DUPLICATE_REASON, refusedMedia };
    const created = existing === null ? ImportOutcome.Created : ImportOutcome.Superseded;
    const isWithExceptions = refusedMedia.length > 0;
    return {
      outcome: isWithExceptions ? ImportOutcome.CreatedWithExceptions : created,
      sourceId: outcome.sourceId,
      reason: null,
      refusedMedia,
    };
  }

  async function importRaw({ raw, index }: { raw: unknown; index: number }): Promise<ImportResult> {
    const reference = referenceSchema.safeParse(raw);
    const externalReference = reference.success ? reference.data.externalReference : null;
    const parsed = importItemSchema.safeParse(raw);
    if (!parsed.success) return { index, externalReference, suggestedBox: null, ...failed({ reason: issuesOf({ error: parsed.error }) }) };
    try {
      return { index, externalReference, suggestedBox: null, ...(await importItem({ item: parsed.data })) };
    } catch {
      console.error(IMPORT_FAILED_LOG);
      return { index, externalReference, suggestedBox: null, ...failed({ reason: STORAGE_ERROR_MESSAGE }) };
    }
  }

  server.registerTool(
    Tool.ImportSources,
    {
      description:
        'Imports a batch of notes with their provenance through the same intake as remember. Each item carries an external reference and its original date: the same reference with the same content is skipped, with new content it becomes a new version that supersedes the old one. The verifier reads an item, in any box, only when it sets verify. One bad item never stops the batch. Owner only.',
      inputSchema: z.object({
        items: z
          .array(z.unknown())
          .min(1)
          .max(IMPORT_BATCH_MAX_ITEMS)
          .refine((items) => importBatchBytes({ items }) <= IMPORT_BATCH_MAX_BYTES, { message: BATCH_TOO_LARGE_MESSAGE }),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ items }) => {
      const results = await items.reduce<Promise<ImportResult[]>>(
        async (previous, raw, index) => [...(await previous), await importRaw({ raw, index })],
        Promise.resolve([]),
      );
      const counts = Object.fromEntries(
        Object.values(ImportOutcome).map((outcome) => [outcome, results.filter((result) => result.outcome === outcome).length]),
      );
      return simpleResult({ content: { counts, results } });
    },
  );

  server.registerTool(
    Tool.AcceptFacts,
    {
      description:
        'Accepts every proposed fact and relationship of the chosen sources: by source ids, by external reference prefix, or both. With dryRun it only counts. Every source touched is audited. Owner only.',
      inputSchema: z.object({
        sourceIds: z.array(identifierSchema).min(1).max(ACCEPT_SOURCE_IDS_MAX_COUNT).optional(),
        externalReferencePrefix: z.string().min(1).max(EXTERNAL_REFERENCE_MAX_LENGTH).optional(),
        dryRun: z.boolean().optional(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ sourceIds, externalReferencePrefix, dryRun }) => {
      if (sourceIds === undefined && externalReferencePrefix === undefined) return errorResult({ message: SELECTION_REQUIRED_MESSAGE });
      const selection: AcceptSelection = {
        sourceIds: sourceIds === undefined ? [] : sourceIds,
        externalReferencePrefix: externalReferencePrefix === undefined ? null : externalReferencePrefix,
      };
      const touched = (await context.importRepository.proposedBySource({ boxScope: boxScopeOf({ scope }), selection })).filter(
        (source) => source.facts + source.relationships > 0,
      );
      const totals = {
        sources: touched.length,
        facts: touched.reduce((sum, source) => sum + source.facts, 0),
        relationships: touched.reduce((sum, source) => sum + source.relationships, 0),
      };
      if (dryRun === true) return simpleResult({ content: { ...totals, accepted: false } });
      const at = instantOf({ clock: context.clock });
      await context.importRepository.acceptProposed({
        boxScope: boxScopeOf({ scope }),
        selection,
        audits: touched.map((source) => ({
          role: scope.role,
          action: Tool.AcceptFacts,
          table: AuditedTable.Sources,
          target: source.sourceId,
          detail: `${source.facts} facts and ${source.relationships} relationships: ${FACTS_ACCEPTED_DETAIL}`,
          domain: source.domain,
          sensitivity: source.sensitivity,
          boxId: source.boxId,
          at,
        })),
      });
      return simpleResult({ content: { ...totals, accepted: true } });
    },
  );
}
