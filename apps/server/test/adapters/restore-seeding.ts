import { CandidateReason, CandidateStatus, ChunkJudgmentStage, EntityKind, FactStatus, RelationKind, ReviewOrigin } from '@akasha/core';
import type { SqlDatabase } from '@akasha/store-sqlite';
import type { RestoreSeedingPort } from '../restore-seeding-port';

const ENTITY_CREATED_AT = '2020-01-01T00:00:00.000Z';
const TRANSIENT_SOURCE_REFERENCE = 'tmp:gone';
const JUDGMENT_MODEL = 'test';
const JUDGMENT_PROMPT_VERSION = 'v1';

async function createEntityOf({ database }: { database: SqlDatabase }): Promise<number> {
  await database.run({ sql: 'INSERT INTO entities_unified (created_at) VALUES (?)', params: [ENTITY_CREATED_AT] });
  const entity = await database.first<{ id: number }>({ sql: 'SELECT MAX(id) AS id FROM entities_unified', params: [] });
  if (entity === null) throw new Error('entity missing');
  return entity.id;
}

export function sqlRestoreSeedingOf({ database }: { database: SqlDatabase }): RestoreSeedingPort {
  return {
    applyExtras: async () => {
      await database.run({ sql: "UPDATE entity_names SET kind = 'company' WHERE name = 'Bruno Lima'", params: [] });
      await database.run({
        sql: `INSERT INTO evidence_unified (source_id, kind, quote, entity_id, domain, sensitivity, box_id)
          SELECT s.id, 'mention', 'Bruno', e.entity_id, s.domain, s.sensitivity, s.box_id FROM sources s JOIN entity_names e ON e.box_id = s.box_id
          WHERE s.external_reference = 'notion:roadmap' AND s.superseded_by IS NULL AND e.name = 'Bruno Lima'`,
        params: [],
      });
      await database.run({
        sql: `UPDATE facts_unified SET object_entity_id = (SELECT entity_id FROM entity_names WHERE name = 'Ana Souza' AND box_id = facts_unified.box_id),
          evidence_id = (SELECT id FROM evidence_unified WHERE source_id = facts_unified.source_id AND kind = 'excerpt' ORDER BY id LIMIT 1)
          WHERE predicate = 'works_at'`,
        params: [],
      });
      await database.run({
        sql: `UPDATE commitments_unified SET evidence_id = (SELECT id FROM evidence_unified WHERE source_id = commitments_unified.source_id AND kind = 'excerpt' ORDER BY id LIMIT 1)
          WHERE status = 'open'`,
        params: [],
      });
      await database.run({
        sql: "UPDATE sources SET occurred_at = '2018-12-31', injection_suspected = 1, divergences = '[\"higher_sensitivity\"]' WHERE external_reference = 'drive:vault'",
        params: [],
      });
      await database.run({
        sql: "UPDATE enrichment_queue SET status = 'done' WHERE source_id IN (SELECT id FROM sources WHERE title = 'Garden')",
        params: [],
      });
    },
    seedRendition: async ({ rendition }) => {
      await database.transaction([
        {
          sql: 'INSERT OR IGNORE INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)',
          params: [rendition.renditionSha256, rendition.renditionMime, rendition.renditionBytes, rendition.at],
        },
        { sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: [rendition.sourceId, rendition.renditionSha256] },
        {
          sql: 'INSERT OR IGNORE INTO media_renditions (original_sha256, rendition_sha256) VALUES (?, ?)',
          params: [rendition.originalSha256, rendition.renditionSha256],
        },
      ]);
      await database.run({
        sql: `INSERT INTO media_preparations (original_sha256, status, attempts, uploaded_bytes, next_attempt_at, last_error, rendered_by, updated_at)
          VALUES (?, 'done', 0, ?, ?, NULL, 'server', ?)`,
        params: [rendition.originalSha256, rendition.originalBytes, rendition.at, rendition.at],
      });
      await database.run({
        sql: "UPDATE media_jobs SET status = 'rendered', updated_at = ? WHERE source_id = ? AND sha256 = ?",
        params: [rendition.at, rendition.sourceId, rendition.originalSha256],
      });
    },
    seedClientRows: async ({ rows }) => {
      const clientBox = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [rows.box.slug] });
      const source = await database.first<{ id: string }>({
        sql: 'SELECT id FROM sources WHERE external_reference = ? AND superseded_by IS NULL',
        params: [rows.sourceExternalReference],
      });
      const clientEntityId = await createEntityOf({ database });
      if (clientBox === null || source === null) throw new Error('client seed rows missing');
      await database.run({
        sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
          VALUES (?, 0, ?, ?, 0, ?, ?, ?, ?)`,
        params: [
          source.id,
          rows.windowSha256,
          rows.judgmentKind,
          rows.judgmentStage,
          JUDGMENT_MODEL,
          JUDGMENT_PROMPT_VERSION,
          ENTITY_CREATED_AT,
        ],
      });
      await database.run({
        sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
          VALUES (?, 'Ana Souza', 'ana souza', ?, ?, ?, ?, ?, ?)`,
        params: [clientEntityId, EntityKind.Person, source.id, ENTITY_CREATED_AT, rows.box.domain, rows.box.sensitivity, clientBox.id],
      });
      const doraEntityId = await createEntityOf({ database });
      const nunesEntityId = await createEntityOf({ database });
      await database.transaction([
        {
          sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
            VALUES (?, 'Dora Nunes', 'dora nunes', ?, ?, ?, ?, ?, ?)`,
          params: [doraEntityId, EntityKind.Person, source.id, ENTITY_CREATED_AT, rows.box.domain, rows.box.sensitivity, clientBox.id],
        },
        {
          sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
            VALUES (?, 'D. Nunes', 'd nunes', ?, ?, ?, ?, ?, ?)`,
          params: [nunesEntityId, EntityKind.Person, source.id, ENTITY_CREATED_AT, rows.box.domain, rows.box.sensitivity, clientBox.id],
        },
        {
          sql: 'INSERT INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status) VALUES (?, ?, ?, ?, ?, ?)',
          params: [
            Math.min(doraEntityId, nunesEntityId),
            clientBox.id,
            Math.max(doraEntityId, nunesEntityId),
            clientBox.id,
            CandidateReason.AliasOnly,
            CandidateStatus.Pending,
          ],
        },
      ]);
    },
    findLinkablePair: () =>
      database.first<{ entityAId: number; entityBId: number }>({
        sql: `SELECT work.entity_id AS entityAId, client.entity_id AS entityBId FROM entity_names work JOIN entity_names client ON client.normalized_name = work.normalized_name
          WHERE work.normalized_name = 'ana souza' AND work.box_id <> client.box_id AND work.entity_id <> client.entity_id ORDER BY work.entity_id LIMIT 1`,
        params: [],
      }),
    seedFriendEdge: async ({ pair }) => {
      const source = await database.first<{ id: string; box_id: number; domain: string; sensitivity: string }>({
        sql: 'SELECT id, box_id, domain, sensitivity FROM sources WHERE external_reference IS NOT ? ORDER BY id LIMIT 1',
        params: [TRANSIENT_SOURCE_REFERENCE],
      });
      if (source === null) throw new Error('link seed source missing');
      await database.run({
        sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
          VALUES (?, ?, ?, NULL, '2026-01-01', NULL, 0.9, 'test', ?, 'quote', ?, ?, ?, ?, ?)`,
        params: [
          pair.entityAId,
          pair.entityBId,
          RelationKind.Friend,
          FactStatus.Accepted,
          source.id,
          ReviewOrigin.Owner,
          source.domain,
          source.sensitivity,
          source.box_id,
        ],
      });
    },
    seedJudgedEdges: async ({ sourceExternalReference, judgedEdges }) => {
      const source = await database.first<{ id: string; box_id: number; domain: string; sensitivity: string }>({
        sql: 'SELECT id, box_id, domain, sensitivity FROM sources WHERE external_reference = ? AND superseded_by IS NULL',
        params: [sourceExternalReference],
      });
      const entities = await database.all<{ id: number }>({ sql: 'SELECT id FROM entities_unified ORDER BY id LIMIT 2', params: [] });
      const [fromEntity, toEntity] = entities;
      if (source === null || fromEntity === undefined || toEntity === undefined) throw new Error('judged edge seed rows missing');
      await database.transaction(
        judgedEdges.flatMap((judged) => [
          {
            sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
              VALUES (?, ?, ?, NULL, ?, NULL, 0.9, 'test', ?, 'quote', ?, ?, ?, ?, ?)`,
            params: [
              fromEntity.id,
              toEntity.id,
              RelationKind.Friend,
              judged.validFrom,
              FactStatus.Accepted,
              source.id,
              ReviewOrigin.Owner,
              source.domain,
              source.sensitivity,
              source.box_id,
            ],
          },
          {
            sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
              VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
            params: [
              source.id,
              judged.windowIndex,
              judged.windowSha256,
              judged.kind,
              ChunkJudgmentStage.Full,
              JUDGMENT_MODEL,
              JUDGMENT_PROMPT_VERSION,
              ENTITY_CREATED_AT,
            ],
          },
          {
            sql: 'INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES ((SELECT MAX(id) FROM edges_unified), ?, ?, ?)',
            params: [source.id, judged.windowIndex, judged.windowSha256],
          },
        ]),
      );
    },
    linkSplitParts: async ({ parentSourceId, parts }) => {
      await database.transaction(
        parts.map(({ externalReference, partIndex }) => ({
          sql: 'UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE external_reference = ?',
          params: [parentSourceId, partIndex, externalReference],
        })),
      );
    },
    createFreshEntity: () => createEntityOf({ database }),
  };
}
