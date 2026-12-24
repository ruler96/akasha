import {
  sqlAuditLog,
  sqlEdgeOriginRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlGraphReadModel,
  sqlUnifiedEntityRepository,
  sqlGraphRepository,
  sqlUnitOfWork,
} from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import {
  EDGE_CONFIDENCE_BY_KIND,
  EDGE_ENTITY_SIMILARITY_THRESHOLD,
  EDGE_MERGE_CANDIDATE_LABEL,
  EdgeConfidence,
  EntityRole,
  ValidFromOrigin,
  EmbedOutcomeKind,
  ProviderFailureKind,
  Domain,
  FactStatus,
  RelationKind,
  ReviewOrigin,
  Sensitivity,
  defaultBoxSlug,
  type Embedder,
  type SqlDatabase,
} from '@akasha/core';
import { withBrain } from './brain';
import { createOwner } from './owners';
import { edgeWriterOf } from '../src/edge-entity-writer';
import { acceptProposedRelationships } from '../src/relationship-review';
import { relationshipView } from '../src/relationships';
import type { EdgeWriter } from '../src/chunk-edge-runner';
import {
  AgentRole,
  boxScopeOf,
  constantOwnerRelationshipReviewOf,
  constantOwnerTimeZoneOf,
  RelationshipReview,
  type UnitOfWork,
} from '@akasha/core';

const NOW_MILLISECONDS = Date.UTC(2026, 11, 22, 10, 0, 0);
const NOW = new Date(NOW_MILLISECONDS).toISOString();
type EdgeWriterRequest = Parameters<EdgeWriter['operationsOf']>[0];

function committingWriterOf({ unitOfWork, writer }: { unitOfWork: UnitOfWork; writer: EdgeWriter }): {
  write: (request: EdgeWriterRequest) => Promise<void>;
} {
  return { write: async (request) => unitOfWork.commit({ operations: await writer.operationsOf(request) }) };
}

const WINDOW_INDEX = 0;
const WINDOW_SHA256 = 'a'.repeat(64);
const SOURCE_ID = 'source-writer';
const MODEL = 'test-model';
const BOX_SLUG = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
const OTHER_SOURCE_ID = 'source-writer-other-box';
const OTHER_CONTENT_HASH = 'e'.repeat(64);
const clock = { now: () => NOW_MILLISECONDS };

function fakeEmbedderOf({
  vectorsByText,
  fails = false,
}: {
  vectorsByText: Record<string, number[]>;
  fails?: boolean;
}): Embedder & { calls: number } {
  const embedder = {
    model: 'fake',
    dimension: 2,
    calls: 0,
    embed: async ({ texts }: { texts: string[] }) => {
      embedder.calls += 1;
      if (fails) return { outcome: EmbedOutcomeKind.Failed as const, kind: ProviderFailureKind.ProviderDown };
      return { outcome: EmbedOutcomeKind.Vectors as const, vectors: texts.map((text) => vectorsByText[text] ?? [0, 1]) };
    },
  };
  return embedder;
}

function unitVectorWithCosineOf({ cosine }: { cosine: number }): number[] {
  return [cosine, Math.sqrt(1 - cosine * cosine)];
}

async function seedSource({
  database,
  sourceId = SOURCE_ID,
  domain = Domain.Work,
  sensitivity = Sensitivity.Personal,
  contentHash = 'd'.repeat(64),
}: {
  database: SqlDatabase;
  sourceId?: string;
  domain?: Domain;
  sensitivity?: Sensitivity;
  contentHash?: string;
}): Promise<void> {
  await database.run({
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, ?, ?, 0, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
    params: [sourceId, contentHash, `r2-${sourceId}`, NOW, domain, sensitivity, defaultBoxSlug({ domain, sensitivity })],
  });
}

async function edgeRows({
  database,
}: {
  database: SqlDatabase;
}): Promise<
  { relation: string; label: string | null; status: string; evidence: string; confidence: number; fromName: string; toName: string }[]
> {
  return database.all({
    sql: `SELECT e.relation AS relation, e.label AS label, e.status AS status, e.evidence AS evidence, e.confidence AS confidence,
        f.name AS fromName, t.name AS toName
      FROM edges_unified e JOIN entity_names f ON f.entity_id = e.from_entity_id AND f.box_id = e.box_id JOIN entity_names t ON t.entity_id = e.to_entity_id AND t.box_id = e.box_id ORDER BY e.id`,
    params: [],
  });
}

async function entityNames({ database }: { database: SqlDatabase }): Promise<string[]> {
  const rows = await database.all<{ name: string }>({ sql: 'SELECT name FROM entity_names ORDER BY entity_id', params: [] });
  return rows.map(({ name }) => name);
}

const HELENA_EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'sócia da Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};

async function validFromRowsOf({ database }: { database: SqlDatabase }): Promise<{ validFrom: string; origin: string }[]> {
  return database.all({ sql: 'SELECT valid_from AS validFrom, valid_from_origin AS origin FROM edges_unified ORDER BY id', params: [] });
}

describe('edge entity writer', () => {
  it('writes the same chunk twice without duplicating its edges or origins', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
          }),
        });
        const request = { sourceId: SOURCE_ID, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }] };
        await writer.write(request);
        await writer.write(request);
        expect(await edgeRows({ database })).toHaveLength(1);
        const origins = await database.all<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM edge_origins_unified', params: [] });
        expect(origins).toEqual([{ count: 1 }]);
      },
    });
  });

  it('stores valid-from as the owner local day, so a relationship written late in UTC is active on the owner day', async () => {
    const owner = await createOwner();
    const lateUtcClock = { now: () => Date.UTC(2026, 11, 23, 2, 30) };
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'America/Sao_Paulo' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock: lateUtcClock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        const rows = await database.all<{ validFrom: string }>({ sql: 'SELECT valid_from AS validFrom FROM edges_unified', params: [] });
        expect(rows).toEqual([{ validFrom: '2026-12-22' }]);
      },
    });
  });

  it('creates the entities and a proposed edge grounded in its evidence, without asking the embedder when no name is near', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const embedder = fakeEmbedderOf({ vectorsByText: {} });
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder,
            clock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        expect(await edgeRows({ database })).toEqual([
          {
            relation: RelationKind.MemberOf,
            label: 'member_of',
            status: FactStatus.Proposed,
            evidence: 'sócia da Brisa Tecnologia',
            confidence: expect.any(Number),
            fromName: 'Helena',
            toName: 'Brisa Tecnologia',
          },
        ]);
        expect(embedder.calls).toBe(0);
      },
    });
  });

  it('attaches to an entity whose name matches exactly, with no new entity', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
          }),
        });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, to: 'brisa tecnologia' }] }],
        });
        expect(await entityNames({ database })).toEqual(['Helena', 'Brisa Tecnologia']);
      },
    });
  });

  it('records a merge candidate when a similar name is above the threshold, and still creates the entity', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [{ ...HELENA_EDGE, from: 'Helena Prado', to: 'Brisa Tecnologia' }],
            },
          ],
        });
        const cosine = EDGE_ENTITY_SIMILARITY_THRESHOLD + 0.05;
        const vectorsByText = { 'Helena Prado Lemos': unitVectorWithCosineOf({ cosine }), 'Helena Prado': [1, 0] };
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText }),
            clock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [{ ...HELENA_EDGE, from: 'Helena Prado Lemos', to: 'Brisa Tecnologia' }],
            },
          ],
        });
        const merges = (await edgeRows({ database })).filter(({ label }) => label === EDGE_MERGE_CANDIDATE_LABEL);
        expect(merges).toEqual([
          expect.objectContaining({
            relation: RelationKind.Other,
            status: FactStatus.Proposed,
            fromName: 'Helena Prado Lemos',
            toName: 'Helena Prado',
          }),
        ]);
        expect(await entityNames({ database })).toEqual(['Helena Prado', 'Brisa Tecnologia', 'Helena Prado Lemos']);
      },
    });
  });

  it('records no merge candidate below the threshold', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [{ ...HELENA_EDGE, from: 'Helena Prado', to: 'Brisa Tecnologia' }],
            },
          ],
        });
        const cosine = EDGE_ENTITY_SIMILARITY_THRESHOLD - 0.3;
        const vectorsByText = { 'Helena Prado Lemos': unitVectorWithCosineOf({ cosine }), 'Helena Prado': [1, 0] };
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText }),
            clock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [{ ...HELENA_EDGE, from: 'Helena Prado Lemos', to: 'Brisa Tecnologia' }],
            },
          ],
        });
        expect((await edgeRows({ database })).filter(({ label }) => label === EDGE_MERGE_CANDIDATE_LABEL)).toEqual([]);
      },
    });
  });

  it('writes an edge from the owner once, on one owner entity marked as the owner', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
          }),
        });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [
                {
                  ...HELENA_EDGE,
                  from: 'dono',
                  relation: RelationKind.Spouse,
                  label: 'spouse',
                  to: 'Helena',
                  evidence: 'Helena é a esposa do dono',
                },
              ],
            },
          ],
        });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [
                {
                  ...HELENA_EDGE,
                  from: 'dono',
                  relation: RelationKind.Friend,
                  label: 'friend',
                  to: 'Tomás',
                  evidence: 'Tomás é amigo do dono',
                },
              ],
            },
          ],
        });
        expect(await database.all({ sql: 'SELECT name, role FROM entity_names WHERE role = ?', params: [EntityRole.Owner] })).toEqual([
          { name: 'dono', role: EntityRole.Owner },
        ]);
        expect((await edgeRows({ database })).map(({ fromName, relation }) => ({ fromName, relation }))).toEqual([
          { fromName: 'dono', relation: RelationKind.Spouse },
          { fromName: 'dono', relation: RelationKind.Friend },
        ]);
      },
    });
  });

  it('writes one owner entity per box, and each owner edge on the owner entity of its own box', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await seedSource({
          database,
          sourceId: OTHER_SOURCE_ID,
          domain: Domain.Home,
          sensitivity: Sensitivity.Personal,
          contentHash: OTHER_CONTENT_HASH,
        });
        const writer = writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [
                {
                  ...HELENA_EDGE,
                  from: 'dono',
                  relation: RelationKind.Spouse,
                  label: 'spouse',
                  to: 'Helena',
                  evidence: 'Helena é a esposa do dono',
                },
              ],
            },
          ],
        });
        await writer.write({
          sourceId: OTHER_SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [
                {
                  ...HELENA_EDGE,
                  from: 'dono',
                  relation: RelationKind.Friend,
                  label: 'friend',
                  to: 'Tomás',
                  evidence: 'Tomás é amigo do dono',
                },
              ],
            },
          ],
        });
        const owners = await database.all<{ boxId: number }>({
          sql: 'SELECT box_id AS boxId FROM entity_names WHERE role = ? ORDER BY box_id',
          params: [EntityRole.Owner],
        });
        const [workOwner, homeOwner] = owners;
        if (workOwner === undefined || homeOwner === undefined) throw new Error('one owner entity per box expected');
        expect(new Set(owners.map(({ boxId }) => boxId)).size).toEqual(2);
        expect(
          await database.all<{ relation: string; fromBoxId: number; edgeBoxId: number }>({
            sql: `SELECT e.relation AS relation, f.box_id AS fromBoxId, e.box_id AS edgeBoxId
              FROM edges_unified e JOIN entity_names f ON f.entity_id = e.from_entity_id AND f.box_id = e.box_id WHERE f.role = ? ORDER BY e.id`,
            params: [EntityRole.Owner],
          }),
        ).toEqual([
          { relation: RelationKind.Spouse, fromBoxId: workOwner.boxId, edgeBoxId: workOwner.boxId },
          { relation: RelationKind.Friend, fromBoxId: homeOwner.boxId, edgeBoxId: homeOwner.boxId },
        ]);
      },
    });
  });

  it('stores the date the text states as valid from, with origin stated', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, validFrom: '2019-03-01' }] }],
        });
        expect(await validFromRowsOf({ database })).toEqual([{ validFrom: '2019-03-01', origin: ValidFromOrigin.Stated }]);
      },
    });
  });

  it('uses the source date as valid from when the text states none, with origin source_date', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await database.run({
          sql: "INSERT INTO evidence_unified (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id) VALUES (?, 'date', 'data da nota', NULL, NULL, NULL, '2020-05-10', 'work', 'personal', (SELECT id FROM boxes WHERE slug = ?))",
          params: [SOURCE_ID, BOX_SLUG],
        });
        await writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, validFrom: null }] }],
        });
        expect(await validFromRowsOf({ database })).toEqual([{ validFrom: '2020-05-10', origin: ValidFromOrigin.SourceDate }]);
      },
    });
  });

  it('uses the ingestion day with origin ingestion when neither the text nor the source gives a date', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, validFrom: null }] }],
        });
        expect(await validFromRowsOf({ database })).toEqual([{ validFrom: '2026-12-22', origin: ValidFromOrigin.Ingestion }]);
      },
    });
  });

  it('stores the confidence the model gives, as its numeric value', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [
            { windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, confidence: EdgeConfidence.Explicit }] },
          ],
        });
        expect((await edgeRows({ database })).map(({ confidence }) => confidence)).toEqual([
          EDGE_CONFIDENCE_BY_KIND[EdgeConfidence.Explicit],
        ]);
      },
    });
  });

  it('fails the write when the embedder fails, so the job is retried and nothing is guessed', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        await committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, from: 'Helena Prado' }] }],
        });
        const failing = committingWriterOf({
          unitOfWork: sqlUnitOfWork({ database }),
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: sqlAuditLog({ database }),
            graphRepository: sqlGraphRepository(),
            edgeOriginRepository: sqlEdgeOriginRepository(),
            sources: sqlEdgeSourceCatalog({ database }),
            entities: sqlEntityRepository({ database }),
            unifiedEntities: sqlUnifiedEntityRepository({ database }),
            embedder: fakeEmbedderOf({ vectorsByText: {}, fails: true }),
            clock,
            originModel: MODEL,
          }),
        });
        await expect(
          failing.write({
            sourceId: SOURCE_ID,
            chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, from: 'Helena Prado Lemos' }] }],
          }),
        ).rejects.toThrow();
      },
    });
  });
});

const PROPOSED_EDGE_NAMES = ['Brisa Tecnologia', 'Orion Holding', 'Vale Forte', 'Nuvem Azul', 'Pico Verde'];
const OWNER_SCOPE = { role: AgentRole.Owner, allowedBoxes: null };

function writerWithReviewOf({
  database,
  mode,
}: {
  database: SqlDatabase;
  mode: RelationshipReview;
}): ReturnType<typeof committingWriterOf> {
  return committingWriterOf({
    unitOfWork: sqlUnitOfWork({ database }),
    writer: edgeWriterOf({
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
      relationshipReview: constantOwnerRelationshipReviewOf({ mode }),
      auditLog: sqlAuditLog({ database }),
      graphRepository: sqlGraphRepository(),
      edgeOriginRepository: sqlEdgeOriginRepository(),
      sources: sqlEdgeSourceCatalog({ database }),
      entities: sqlEntityRepository({ database }),
      unifiedEntities: sqlUnifiedEntityRepository({ database }),
      embedder: fakeEmbedderOf({ vectorsByText: {} }),
      clock,
      originModel: MODEL,
    }),
  });
}

async function edgeStatusesOf({ database }: { database: SqlDatabase }): Promise<{ status: string; reviewOrigin: string }[]> {
  return database.all({ sql: 'SELECT status, review_origin AS reviewOrigin FROM edges_unified ORDER BY id', params: [] });
}

async function entityIdOf({ database, name }: { database: SqlDatabase; name: string }): Promise<{ entityId: number; boxId: number }> {
  const row = await database.first<{ entityId: number; boxId: number }>({
    sql: 'SELECT entity_id AS entityId, box_id AS boxId FROM entity_names WHERE name = ?',
    params: [name],
  });
  if (row === null) throw new Error(`entity ${name} not found`);
  return row;
}

describe('relationships accepted automatically', () => {
  it('writes new relationships accepted and automatic when the owner accepts them automatically', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = writerWithReviewOf({ database, mode: RelationshipReview.AcceptAutomatically });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        expect(await edgeStatusesOf({ database })).toEqual([{ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic }]);
      },
    });
  });

  it('shows a relationship to the reader only after it is accepted automatically, and marks it not reviewed by the owner', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        const graphReadModel = sqlGraphReadModel({ database });
        const helena = await entityIdOf({ database, name: 'Helena' });
        const readNeighbors = () =>
          graphReadModel.neighborEdges({
            entityId: helena.entityId,
            boxId: helena.boxId,
            asOf: '2026-12-31',
            limit: 10,
            boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
            ignoredChunkKinds: [],
          });
        expect(await readNeighbors()).toEqual([]);

        await acceptProposedRelationships({
          graphReadModel,
          graphRepository: sqlGraphRepository(),
          unitOfWork: sqlUnitOfWork({ database }),
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        });

        const neighbors = await readNeighbors();
        expect(neighbors.map((edge) => relationshipView({ edge, viewpointEntityId: helena.entityId }))).toMatchObject([
          { relation: RelationKind.MemberOf, other: 'Brisa Tecnologia', status: FactStatus.Accepted, reviewedByOwner: false },
        ]);
      },
    });
  });

  it('accepts the proposed relationships once, and a second run changes nothing', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews });
        const edges = PROPOSED_EDGE_NAMES.map((name) => ({ ...HELENA_EDGE, to: name, evidence: `Helena com ${name}` }));
        await writer.write({ sourceId: SOURCE_ID, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges }] });
        const accept = () =>
          acceptProposedRelationships({
            graphReadModel: sqlGraphReadModel({ database }),
            graphRepository: sqlGraphRepository(),
            unitOfWork: sqlUnitOfWork({ database }),
            boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
          });

        await accept();
        const afterFirstRun = await edgeStatusesOf({ database });
        await accept();

        expect(afterFirstRun).toEqual(
          PROPOSED_EDGE_NAMES.map(() => ({ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic })),
        );
        expect(await edgeStatusesOf({ database })).toEqual(afterFirstRun);
      },
    });
  });

  it('keeps merge candidates proposed to the owner in automatic mode, and accepts only the relationships', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writeWith = (vectorsByText: Record<string, number[]>) =>
          committingWriterOf({
            unitOfWork: sqlUnitOfWork({ database }),
            writer: edgeWriterOf({
              ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
              relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
              auditLog: sqlAuditLog({ database }),
              graphRepository: sqlGraphRepository(),
              edgeOriginRepository: sqlEdgeOriginRepository(),
              sources: sqlEdgeSourceCatalog({ database }),
              entities: sqlEntityRepository({ database }),
              unifiedEntities: sqlUnifiedEntityRepository({ database }),
              embedder: fakeEmbedderOf({ vectorsByText }),
              clock,
              originModel: MODEL,
            }),
          });
        await writeWith({}).write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [{ ...HELENA_EDGE, from: 'Helena Prado', to: 'Brisa Tecnologia' }],
            },
          ],
        });
        const cosine = EDGE_ENTITY_SIMILARITY_THRESHOLD + 0.05;
        await writeWith({ 'Helena Prado Lemos': unitVectorWithCosineOf({ cosine }), 'Helena Prado': [1, 0] }).write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [{ ...HELENA_EDGE, from: 'Helena Prado Lemos', to: 'Brisa Tecnologia' }],
            },
          ],
        });
        const proposedLabelsOf = () =>
          database.all<{ label: string | null }>({
            sql: 'SELECT label FROM edges_unified WHERE status = ? ORDER BY id',
            params: [FactStatus.Proposed],
          });

        expect(await proposedLabelsOf()).toEqual([{ label: EDGE_MERGE_CANDIDATE_LABEL }]);
        expect(
          await database.all({
            sql: 'SELECT status, review_origin AS reviewOrigin FROM edges_unified WHERE label = ?',
            params: [EDGE_MERGE_CANDIDATE_LABEL],
          }),
        ).toEqual([{ status: FactStatus.Proposed, reviewOrigin: ReviewOrigin.Owner }]);

        await acceptProposedRelationships({
          graphReadModel: sqlGraphReadModel({ database }),
          graphRepository: sqlGraphRepository(),
          unitOfWork: sqlUnitOfWork({ database }),
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        });

        expect(await proposedLabelsOf()).toEqual([{ label: EDGE_MERGE_CANDIDATE_LABEL }]);
      },
    });
  });

  const BACKFILL_PROPOSED_EDGE_COUNT = 250;

  it('accepts more proposed relationships than one statement can bind, in batches', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = writerWithReviewOf({ database, mode: RelationshipReview.OwnerReviews });
        const edges = Array.from({ length: BACKFILL_PROPOSED_EDGE_COUNT }, (_, index) => ({
          ...HELENA_EDGE,
          to: `Pessoa ${index}`,
          evidence: `Helena com Pessoa ${index}`,
        }));
        await writer.write({ sourceId: SOURCE_ID, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges }] });

        await acceptProposedRelationships({
          graphReadModel: sqlGraphReadModel({ database }),
          graphRepository: sqlGraphRepository(),
          unitOfWork: sqlUnitOfWork({ database }),
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        });

        expect(
          await database.all({ sql: 'SELECT COUNT(*) AS count FROM edges_unified WHERE status = ?', params: [FactStatus.Proposed] }),
        ).toEqual([{ count: 0 }]);
        expect(
          await database.all({
            sql: 'SELECT COUNT(*) AS count FROM edges_unified WHERE review_origin = ?',
            params: [ReviewOrigin.Automatic],
          }),
        ).toEqual([{ count: edges.length }]);
      },
    });
  });

  it('the owner reaches a partner of a partner through the chain of written edges', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database });
        const writer = writerWithReviewOf({ database, mode: RelationshipReview.AcceptAutomatically });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [
                {
                  ...HELENA_EDGE,
                  from: 'dono',
                  relation: RelationKind.Spouse,
                  label: 'spouse',
                  to: 'Helena',
                  evidence: 'Helena é a esposa do dono',
                },
              ],
            },
          ],
        });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [
            {
              windowIndex: WINDOW_INDEX,
              windowSha256: WINDOW_SHA256,
              edges: [
                {
                  ...HELENA_EDGE,
                  from: 'Helena',
                  relation: RelationKind.Spouse,
                  label: 'spouse',
                  to: 'Marcos',
                  evidence: 'Marcos é o marido da Helena',
                },
              ],
            },
          ],
        });
        const ownerEntity = await database.first<{ entityId: number; boxId: number }>({
          sql: 'SELECT entity_id AS entityId, box_id AS boxId FROM entity_names WHERE role = ?',
          params: [EntityRole.Owner],
        });
        const marcos = await entityIdOf({ database, name: 'Marcos' });
        if (ownerEntity === null) throw new Error('owner entity not written');
        const path = await sqlGraphReadModel({ database }).reachedPath({
          entityId: ownerEntity.entityId,
          depth: 2,
          limit: 10,
          boxId: ownerEntity.boxId,
          asOf: '2026-12-31',
          targetEntityId: marcos.entityId,
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
          ignoredChunkKinds: [],
        });
        expect(path).not.toBeNull();
      },
    });
  });
});
