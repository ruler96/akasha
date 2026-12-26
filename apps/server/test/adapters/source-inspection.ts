import type { MediaRow } from '../brain-media-port';
import type { SqlDatabase, SqlParameter } from '@akasha/store-sqlite';
import type {
  AuditAction,
  FactObjectValidity,
  SourceBoxPlacement,
  SourceDivergences,
  SourceInspectionPort,
  SourcePart,
  SourceVersion,
  StoredImportedSource,
  StoredSourceSummary,
  VerificationAnswer,
} from '../source-inspection-port';

const MEMORY_TABLES = ['sources', 'source_chunks', 'evidence_unified', 'entities_unified', 'edges_unified'];

export function sqlSourceInspectionOf({ database }: { database: SqlDatabase }): SourceInspectionPort {
  async function total({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<number> {
    const [row] = await database.all<{ total: number }>({ sql, params });
    if (row === undefined) throw new Error('Count unavailable');
    return row.total;
  }
  return {
    sourceCount: () => total({ sql: 'SELECT COUNT(*) AS total FROM sources', params: [] }),
    sourceCountOfId: ({ sourceId }) => total({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE id = ?', params: [sourceId] }),
    memoryCounts: async () => {
      const entries = await Promise.all(
        MEMORY_TABLES.map(async (table) => [table, await total({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] })] as const),
      );
      return Object.fromEntries(entries);
    },
    queueSource: async ({ source }) => {
      await database.run({
        sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
          VALUES (?, 'note', ?, ?, ?, ?, ?, ?, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
        params: [
          source.sourceId,
          source.contentHash,
          `r2-${source.sourceId}`,
          source.ingestedAt,
          source.domain,
          source.sensitivity,
          Number(source.injectionSuspected),
          source.boxSlug,
        ],
      });
      await database.run({
        sql: `INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity, box_id)
          VALUES (?, ?, 'pending', ?, ?, ?, (SELECT id FROM boxes WHERE slug = ?))`,
        params: [source.sourceId, source.text, source.ingestedAt, source.domain, source.sensitivity, source.boxSlug],
      });
    },
    sourceCountByTitle: ({ title }) =>
      database.all<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE title = ?', params: [title] }),
    sourceIdsById: ({ sourceId }) => database.all<{ id: string }>({ sql: 'SELECT id FROM sources WHERE id = ?', params: [sourceId] }),
    factObjectValidity: ({ factId }) =>
      database.all<FactObjectValidity>({
        sql: 'SELECT object_text AS object, valid_to AS validTo FROM facts_unified WHERE id = ?',
        params: [factId],
      }),
    factIdsByPredicate: ({ predicate }) =>
      database.all<{ id: number }>({ sql: 'SELECT id FROM facts_unified WHERE predicate = ?', params: [predicate] }),
    factStatusesById: ({ factId }) =>
      database.all<{ status: string }>({ sql: 'SELECT status FROM facts_unified WHERE id = ?', params: [factId] }),
    acceptFactsByPredicate: async ({ predicate }) => {
      await database.run({ sql: "UPDATE facts_unified SET status = 'accepted' WHERE predicate = ?", params: [predicate] });
    },
    mediaRows: () => database.all<MediaRow>({ sql: 'SELECT sha256, mime, size FROM media', params: [] }),
    mediaCounts: () => database.all<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM media', params: [] }),
    sourceCountOfReference: ({ externalReference }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE external_reference = ?', params: [externalReference] }),
    sourceCountWithReference: () =>
      total({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE external_reference IS NOT NULL', params: [] }),
    sourceIdsOfReference: ({ externalReference }) =>
      database.all<{ id: string }>({ sql: 'SELECT id FROM sources WHERE external_reference = ?', params: [externalReference] }),
    sourceSummary: ({ sourceId }) =>
      database.all<StoredSourceSummary>({
        sql: 'SELECT media_type AS type, title, occurred_at AS occurredAt, url, intake_model AS model FROM sources WHERE id = ?',
        params: [sourceId],
      }),
    importedSource: ({ externalReference }) =>
      database.all<StoredImportedSource>({
        sql: 'SELECT original_date AS originalDate, occurred_at AS occurredAt, external_reference AS externalReference, ingested_at AS ingestedAt, url, intake_model AS model, superseded_by AS supersededBy FROM sources WHERE external_reference = ?',
        params: [externalReference],
      }),
    sourceVersions: ({ externalReference }) =>
      database.all<SourceVersion>({
        sql: 'SELECT id, superseded_by AS supersededBy FROM sources WHERE external_reference = ? ORDER BY rowid',
        params: [externalReference],
      }),
    sourceSensitivities: ({ sourceIds }) =>
      database.all<{ sensitivity: string }>({
        sql: `SELECT sensitivity FROM sources WHERE id IN (${sourceIds.map(() => '?').join(', ')})`,
        params: sourceIds,
      }),
    sourceTitle: ({ sourceId }) => database.all<{ title: string }>({ sql: 'SELECT title FROM sources WHERE id = ?', params: [sourceId] }),
    sourceBoxSlug: ({ sourceId }) =>
      database.all<{ box: string }>({
        sql: 'SELECT b.slug AS box FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.id = ?',
        params: [sourceId],
      }),
    excerptBoxSlugs: ({ sourceId }) =>
      database.all<{ box: string }>({
        sql: "SELECT DISTINCT b.slug AS box FROM search_index si JOIN boxes b ON b.id = si.box_id WHERE si.source_id = ? AND si.kind = 'excerpt'",
        params: [sourceId],
      }),
    sourcePlacement: ({ externalReference }) =>
      database.all<SourceBoxPlacement>({
        sql: 'SELECT s.sensitivity AS sensitivity, s.divergences AS divergences, b.slug AS box FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.external_reference = ?',
        params: [externalReference],
      }),
    sourceParts: ({ sourceId }) =>
      database.all<SourcePart>({
        sql: 'SELECT id, title, part_index AS partIndex, injection_suspected AS injection, box_id AS boxId FROM sources WHERE part_of_source_id = ? ORDER BY part_index',
        params: [sourceId],
      }),
    partTexts: ({ sourceId }) =>
      database.all<{ text: string }>({
        sql: `SELECT q.text AS text FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE s.part_of_source_id = ? ORDER BY s.part_index`,
        params: [sourceId],
      }),
    sourceInjection: ({ sourceId }) =>
      database.all<{ injection: number }>({
        sql: 'SELECT injection_suspected AS injection FROM sources WHERE id = ?',
        params: [sourceId],
      }),
    sourceDivergences: ({ sourceId }) =>
      database.all<{ divergences: string }>({ sql: 'SELECT divergences FROM sources WHERE id = ?', params: [sourceId] }),
    divergencesOfReference: ({ externalReference }) =>
      database.all<{ divergences: string }>({
        sql: 'SELECT divergences FROM sources WHERE external_reference = ?',
        params: [externalReference],
      }),
    distinctReferencedDivergences: () =>
      database.all<{ divergences: string }>({
        sql: 'SELECT DISTINCT divergences FROM sources WHERE external_reference IS NOT NULL',
        params: [],
      }),
    referencedDivergences: () =>
      database.all<SourceDivergences>({
        sql: 'SELECT external_reference AS reference, divergences FROM sources WHERE external_reference IS NOT NULL ORDER BY rowid',
        params: [],
      }),
    divergentSourceIds: () => database.all<{ id: string }>({ sql: "SELECT id FROM sources WHERE divergences <> '[]'", params: [] }),
    referencedSources: () =>
      database.all<{ reference: string }>({
        sql: 'SELECT external_reference AS reference FROM sources WHERE external_reference IS NOT NULL ORDER BY rowid',
        params: [],
      }),
    setDivergences: async ({ externalReference, divergences }) => {
      await database.run({
        sql: 'UPDATE sources SET divergences = ? WHERE external_reference = ?',
        params: [divergences, externalReference],
      });
    },
    queuedTexts: ({ sourceId }) =>
      database.all<{ text: string }>({ sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?', params: [sourceId] }),
    queueStatuses: ({ sourceId }) =>
      database.all<{ status: string }>({ sql: 'SELECT status FROM enrichment_queue WHERE source_id = ?', params: [sourceId] }),
    requestedVerificationIds: () =>
      database.all<{ sourceId: string }>({ sql: 'SELECT source_id AS sourceId FROM source_verification', params: [] }),
    verificationTimes: ({ sourceId }) =>
      database.all<{ verifiedAt: string | null }>({
        sql: 'SELECT verified_at AS verifiedAt FROM source_verification WHERE source_id = ?',
        params: [sourceId],
      }),
    verifiedReferencesByReference: () =>
      database.all<{ reference: string }>({
        sql: 'SELECT s.external_reference AS reference FROM source_verification v JOIN sources s ON s.id = v.source_id WHERE s.external_reference IS NOT NULL ORDER BY s.external_reference',
        params: [],
      }),
    verifiedReferencesByIntake: () =>
      database.all<{ reference: string }>({
        sql: 'SELECT s.external_reference AS reference FROM source_verification v JOIN sources s ON s.id = v.source_id ORDER BY s.rowid',
        params: [],
      }),
    verificationAnswers: () =>
      database.all<VerificationAnswer>({
        sql: 'SELECT s.external_reference AS reference, v.verified_at IS NOT NULL AS answered FROM source_verification v JOIN sources s ON s.id = v.source_id',
        params: [],
      }),
    answeredVerificationCount: () =>
      total({ sql: 'SELECT COUNT(*) AS total FROM source_verification WHERE verified_at IS NOT NULL', params: [] }),
    requestVerificationOfReference: async ({ externalReference, requestedAt }) => {
      await database.run({
        sql: 'INSERT INTO source_verification (source_id, requested_at) SELECT id, ? FROM sources WHERE external_reference = ?',
        params: [requestedAt, externalReference],
      });
    },
    auditCountOfAction: ({ action }) => total({ sql: 'SELECT COUNT(*) AS total FROM audit WHERE action = ?', params: [action] }),
    auditOfAction: ({ action }) =>
      database.all<AuditAction>({ sql: 'SELECT actor, action, detail FROM audit WHERE action = ?', params: [action] }),
    auditDetailsOfTarget: ({ targetId }) =>
      database.all<{ detail: string }>({ sql: 'SELECT detail FROM audit WHERE target_id = ? ORDER BY id', params: [targetId] }),
    backdateAuditOfAction: async ({ action, happenedAt }) => {
      await database.run({ sql: 'UPDATE audit SET happened_at = ? WHERE action = ?', params: [happenedAt, action] });
    },
  };
}
