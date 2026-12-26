import { describe, expect, it } from 'vitest';
import {
  EDGE_CONFIDENCE_BY_KIND,
  EDGE_ENTITY_SIMILARITY_THRESHOLD,
  EDGE_MERGE_CANDIDATE_LABEL,
  EdgeConfidence,
  EdgeJobState,
  EdgeRerunScope,
  EntityRole,
  ValidFromOrigin,
  EmbedOutcomeKind,
  ProviderFailureKind,
  Domain,
  FactStatus,
  RelationKind,
  ReviewOrigin,
  Sensitivity,
  activeEdgeStatusesOf,
  defaultBoxSlug,
  type ChunkJudgment,
  ChunkJudgmentStage,
  ChunkKind,
  type Embedder,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { createOwner } from './owners';
import { edgeWriterOf } from '../src/edge-entity-writer';
import { rerunEdgeExtractionOf } from '../src/edge-rerun';
import { acceptProposedRelationships } from '../src/relationship-review';
import { relationshipView } from '../src/relationships';
import { type EdgeWriter } from '../src/types/chunk-edge-runner.types';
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
type EdgeWriterRequest = Omit<Parameters<EdgeWriter['operationsOf']>[0], 'isComplete'>;

function committingWriterOf({ unitOfWork, writer }: { unitOfWork: UnitOfWork; writer: EdgeWriter }): {
  write: (request: EdgeWriterRequest) => Promise<void>;
} {
  return { write: async (request) => unitOfWork.commit({ operations: await writer.operationsOf({ ...request, isComplete: true }) }) };
}

const V2_PROMPT_VERSION = 'v2';
const V3_PROMPT_VERSION = 'v3';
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
  ports,
  sourceId = SOURCE_ID,
  domain = Domain.Work,
  sensitivity = Sensitivity.Personal,
  contentHash = 'd'.repeat(64),
}: {
  ports: BrainTestPorts;
  sourceId?: string;
  domain?: Domain;
  sensitivity?: Sensitivity;
  contentHash?: string;
}): Promise<void> {
  await ports.sourceSeeding.insertNote({
    note: { sourceId, contentHash, ingestedAt: NOW, domain, sensitivity, boxSlug: defaultBoxSlug({ domain, sensitivity }) },
  });
}

async function edgeRows({
  ports,
}: {
  ports: BrainTestPorts;
}): Promise<
  { relation: string; label: string | null; status: string; evidence: string; confidence: number; fromName: string; toName: string }[]
> {
  return ports.graphInspection.storedEdges();
}

async function entityNames({ ports }: { ports: BrainTestPorts }): Promise<string[]> {
  return ports.graphInspection.entityNames();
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

async function validFromRowsOf({ ports }: { ports: BrainTestPorts }): Promise<{ validFrom: string; origin: string }[]> {
  return ports.graphInspection.edgeValidFromOrigins();
}

describe('edge entity writer', () => {
  it('writes the same chunk twice without duplicating its edges or origins', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
          }),
        });
        const request = { sourceId: SOURCE_ID, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }] };
        await writer.write(request);
        await writer.write(request);
        expect(await edgeRows({ ports })).toHaveLength(1);
        const origins = await ports.graphInspection.edgeOriginCounts();
        expect(origins).toEqual([{ count: 1 }]);
      },
    });
  });

  it('stores valid-from as the owner local day, so a relationship written late in UTC is active on the owner day', async () => {
    const owner = await createOwner();
    const lateUtcClock = { now: () => Date.UTC(2026, 11, 23, 2, 30) };
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'America/Sao_Paulo' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock: lateUtcClock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        const rows = await ports.graphInspection.edgeValidFroms();
        expect(rows).toEqual([{ validFrom: '2026-12-22' }]);
      },
    });
  });

  it('creates the entities and a proposed edge grounded in its evidence, without asking the embedder when no name is near', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const embedder = fakeEmbedderOf({ vectorsByText: {} });
        await committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder,
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        expect(await edgeRows({ ports })).toEqual([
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
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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
        expect(await entityNames({ ports })).toEqual(['Helena', 'Brisa Tecnologia']);
      },
    });
  });

  it('records a merge candidate when a similar name is above the threshold, and still creates the entity', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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
        const merges = (await edgeRows({ ports })).filter(({ label }) => label === EDGE_MERGE_CANDIDATE_LABEL);
        expect(merges).toEqual([
          expect.objectContaining({
            relation: RelationKind.Other,
            status: FactStatus.Proposed,
            fromName: 'Helena Prado Lemos',
            toName: 'Helena Prado',
          }),
        ]);
        expect(await entityNames({ ports })).toEqual(['Helena Prado', 'Brisa Tecnologia', 'Helena Prado Lemos']);
      },
    });
  });

  it('records no merge candidate below the threshold', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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
        expect((await edgeRows({ ports })).filter(({ label }) => label === EDGE_MERGE_CANDIDATE_LABEL)).toEqual([]);
      },
    });
  });

  it('writes an edge from the owner once, on one owner entity marked as the owner', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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
        expect(await ports.graphInspection.entityNamesWithRole({ role: EntityRole.Owner })).toEqual([
          { name: 'dono', role: EntityRole.Owner },
        ]);
        expect((await edgeRows({ ports })).map(({ fromName, relation }) => ({ fromName, relation }))).toEqual([
          { fromName: 'dono', relation: RelationKind.Spouse },
          { fromName: 'dono', relation: RelationKind.Friend },
        ]);
      },
    });
  });

  it('writes one owner entity per box, and each owner edge on the owner entity of its own box', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await seedSource({
          ports,
          sourceId: OTHER_SOURCE_ID,
          domain: Domain.Home,
          sensitivity: Sensitivity.Personal,
          contentHash: OTHER_CONTENT_HASH,
        });
        const writer = writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews });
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
        const owners = await ports.graphInspection.entityBoxIdsWithRole({ role: EntityRole.Owner });
        const [workOwner, homeOwner] = owners;
        if (workOwner === undefined || homeOwner === undefined) throw new Error('one owner entity per box expected');
        expect(new Set(owners.map(({ boxId }) => boxId)).size).toEqual(2);
        expect(await ports.graphInspection.ownerEdgeBoxes({ role: EntityRole.Owner })).toEqual([
          { relation: RelationKind.Spouse, fromBoxId: workOwner.boxId, edgeBoxId: workOwner.boxId },
          { relation: RelationKind.Friend, fromBoxId: homeOwner.boxId, edgeBoxId: homeOwner.boxId },
        ]);
      },
    });
  });

  it('stores the date the text states as valid from, with origin stated', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, validFrom: '2019-03-01' }] }],
        });
        expect(await validFromRowsOf({ ports })).toEqual([{ validFrom: '2019-03-01', origin: ValidFromOrigin.Stated }]);
      },
    });
  });

  it('uses the source date as valid from when the text states none, with origin source_date', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await ports.sourceSeeding.insertDateEvidence({
          evidence: {
            sourceId: SOURCE_ID,
            isoDate: '2020-05-10',
            domain: Domain.Work,
            sensitivity: Sensitivity.Personal,
            boxSlug: BOX_SLUG,
          },
        });
        await writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, validFrom: null }] }],
        });
        expect(await validFromRowsOf({ ports })).toEqual([{ validFrom: '2020-05-10', origin: ValidFromOrigin.SourceDate }]);
      },
    });
  });

  it('uses the ingestion day with origin ingestion when neither the text nor the source gives a date', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, validFrom: null }] }],
        });
        expect(await validFromRowsOf({ ports })).toEqual([{ validFrom: '2026-12-22', origin: ValidFromOrigin.Ingestion }]);
      },
    });
  });

  it('stores the confidence the model gives, as its numeric value', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews }).write({
          sourceId: SOURCE_ID,
          chunks: [
            { windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, confidence: EdgeConfidence.Explicit }] },
          ],
        });
        expect((await edgeRows({ ports })).map(({ confidence }) => confidence)).toEqual([EDGE_CONFIDENCE_BY_KIND[EdgeConfidence.Explicit]]);
      },
    });
  });

  it('fails the write when the embedder fails, so the job is retried and nothing is guessed', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {} }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
          }),
        }).write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [{ ...HELENA_EDGE, from: 'Helena Prado' }] }],
        });
        const failing = committingWriterOf({
          unitOfWork: ports.repositories.unitOfWork,
          writer: edgeWriterOf({
            ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
            relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
            auditLog: ports.repositories.auditLog,
            graphRepository: ports.repositories.graphRepository,
            edgeOriginRepository: ports.repositories.edgeOriginRepository,
            sources: ports.repositories.edgeSources,
            entities: ports.repositories.entityRepository,
            unifiedEntities: ports.repositories.unifiedEntityRepository,
            embedder: fakeEmbedderOf({ vectorsByText: {}, fails: true }),
            clock,
            originModel: MODEL,
            promptVersion: V2_PROMPT_VERSION,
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

function writerWithReviewOf({ ports, mode }: { ports: BrainTestPorts; mode: RelationshipReview }): ReturnType<typeof committingWriterOf> {
  return committingWriterOf({
    unitOfWork: ports.repositories.unitOfWork,
    writer: edgeWriterOf({
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
      relationshipReview: constantOwnerRelationshipReviewOf({ mode }),
      auditLog: ports.repositories.auditLog,
      graphRepository: ports.repositories.graphRepository,
      edgeOriginRepository: ports.repositories.edgeOriginRepository,
      sources: ports.repositories.edgeSources,
      entities: ports.repositories.entityRepository,
      unifiedEntities: ports.repositories.unifiedEntityRepository,
      embedder: fakeEmbedderOf({ vectorsByText: {} }),
      clock,
      originModel: MODEL,
      promptVersion: V2_PROMPT_VERSION,
    }),
  });
}

async function edgeStatusesOf({ ports }: { ports: BrainTestPorts }): Promise<{ status: string; reviewOrigin: string }[]> {
  return ports.graphInspection.edgeReviews();
}

async function entityIdOf({ ports, name }: { ports: BrainTestPorts; name: string }): Promise<{ entityId: number; boxId: number }> {
  const row = await ports.graphInspection.entityLocationByName({ name });
  if (row === null) throw new Error(`entity ${name} not found`);
  return row;
}

describe('relationships accepted automatically', () => {
  it('writes new relationships accepted and automatic when the owner accepts them automatically', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = writerWithReviewOf({ ports, mode: RelationshipReview.AcceptAutomatically });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        expect(await edgeStatusesOf({ ports })).toEqual([{ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic }]);
      },
    });
  });

  it('shows a relationship to the reader only after it is accepted automatically, and marks it not reviewed by the owner', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        const graphReadModel = ports.repositories.graphReadModel;
        const helena = await entityIdOf({ ports, name: 'Helena' });
        const readNeighbors = () =>
          graphReadModel.neighborEdges({
            entityId: helena.entityId,
            boxId: helena.boxId,
            asOf: '2026-12-31',
            limit: 10,
            boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
            visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
            activeEdgeStatuses: activeEdgeStatusesOf(),
          });
        expect(await readNeighbors()).toEqual([]);

        await acceptProposedRelationships({
          graphReadModel,
          graphRepository: ports.repositories.graphRepository,
          unitOfWork: ports.repositories.unitOfWork,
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
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews });
        const edges = PROPOSED_EDGE_NAMES.map((name) => ({ ...HELENA_EDGE, to: name, evidence: `Helena com ${name}` }));
        await writer.write({ sourceId: SOURCE_ID, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges }] });
        const accept = () =>
          acceptProposedRelationships({
            graphReadModel: ports.repositories.graphReadModel,
            graphRepository: ports.repositories.graphRepository,
            unitOfWork: ports.repositories.unitOfWork,
            boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
          });

        await accept();
        const afterFirstRun = await edgeStatusesOf({ ports });
        await accept();

        expect(afterFirstRun).toEqual(
          PROPOSED_EDGE_NAMES.map(() => ({ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic })),
        );
        expect(await edgeStatusesOf({ ports })).toEqual(afterFirstRun);
      },
    });
  });

  it('keeps merge candidates proposed to the owner in automatic mode, and accepts only the relationships', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writeWith = (vectorsByText: Record<string, number[]>) =>
          committingWriterOf({
            unitOfWork: ports.repositories.unitOfWork,
            writer: edgeWriterOf({
              ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
              relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
              auditLog: ports.repositories.auditLog,
              graphRepository: ports.repositories.graphRepository,
              edgeOriginRepository: ports.repositories.edgeOriginRepository,
              sources: ports.repositories.edgeSources,
              entities: ports.repositories.entityRepository,
              unifiedEntities: ports.repositories.unifiedEntityRepository,
              embedder: fakeEmbedderOf({ vectorsByText }),
              clock,
              originModel: MODEL,
              promptVersion: V2_PROMPT_VERSION,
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
        const proposedLabelsOf = () => ports.graphInspection.proposedEdgeLabels({ status: FactStatus.Proposed });

        expect(await proposedLabelsOf()).toEqual([{ label: EDGE_MERGE_CANDIDATE_LABEL }]);
        expect(await ports.graphInspection.edgeReviewsByLabel({ label: EDGE_MERGE_CANDIDATE_LABEL })).toEqual([
          { status: FactStatus.Proposed, reviewOrigin: ReviewOrigin.Owner },
        ]);

        await acceptProposedRelationships({
          graphReadModel: ports.repositories.graphReadModel,
          graphRepository: ports.repositories.graphRepository,
          unitOfWork: ports.repositories.unitOfWork,
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        });

        expect(await proposedLabelsOf()).toEqual([{ label: EDGE_MERGE_CANDIDATE_LABEL }]);
      },
    });
  });

  const BACKFILL_PROPOSED_EDGE_COUNT = 250;

  it('accepts more proposed relationships than one statement can bind, in batches', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = writerWithReviewOf({ ports, mode: RelationshipReview.OwnerReviews });
        const edges = Array.from({ length: BACKFILL_PROPOSED_EDGE_COUNT }, (_, index) => ({
          ...HELENA_EDGE,
          to: `Pessoa ${index}`,
          evidence: `Helena com Pessoa ${index}`,
        }));
        await writer.write({ sourceId: SOURCE_ID, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges }] });

        await acceptProposedRelationships({
          graphReadModel: ports.repositories.graphReadModel,
          graphRepository: ports.repositories.graphRepository,
          unitOfWork: ports.repositories.unitOfWork,
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        });

        expect(await ports.graphInspection.edgeCountByStatus({ status: FactStatus.Proposed })).toEqual([{ count: 0 }]);
        expect(await ports.graphInspection.edgeCountByReviewOrigin({ reviewOrigin: ReviewOrigin.Automatic })).toEqual([
          { count: edges.length },
        ]);
      },
    });
  });

  it('the owner reaches a partner of a partner through the chain of written edges', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = writerWithReviewOf({ ports, mode: RelationshipReview.AcceptAutomatically });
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
        const ownerEntity = await ports.graphInspection.entityLocationByRole({ role: EntityRole.Owner });
        const marcos = await entityIdOf({ ports, name: 'Marcos' });
        if (ownerEntity === null) throw new Error('owner entity not written');
        const path = await ports.repositories.graphReadModel.reachedPath({
          entityId: ownerEntity.entityId,
          depth: 2,
          limit: 10,
          boxId: ownerEntity.boxId,
          asOf: '2026-12-31',
          targetEntityId: marcos.entityId,
          boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
          activeEdgeStatuses: activeEdgeStatusesOf(),
          visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        });
        expect(path).not.toBeNull();
      },
    });
  });
});

const FIRST_WINDOW_SHA256 = 'a'.repeat(64);
const RERUN_WINDOW_SHA256 = 'b'.repeat(64);
const V2_ONLY_EDGE = {
  from: 'Caio',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'Caio é sócio da Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const V3_ONLY_EDGE = {
  from: 'Duda',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'Duda trabalha na Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};

async function rerunWriteOf({ ports, chunks }: { ports: BrainTestPorts; chunks: EdgeWriterRequest['chunks'] }): Promise<void> {
  const rerunWriter = await writerOf({ ports, promptVersion: V3_PROMPT_VERSION });
  await rerunWriter.write({ sourceId: SOURCE_ID, chunks });
}

async function writerOf({ ports, promptVersion }: { ports: BrainTestPorts; promptVersion: string }) {
  return committingWriterOf({
    unitOfWork: ports.repositories.unitOfWork,
    writer: edgeWriterOf({
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
      relationshipReview: constantOwnerRelationshipReviewOf({ mode: RelationshipReview.OwnerReviews }),
      auditLog: ports.repositories.auditLog,
      graphRepository: ports.repositories.graphRepository,
      edgeOriginRepository: ports.repositories.edgeOriginRepository,
      sources: ports.repositories.edgeSources,
      entities: ports.repositories.entityRepository,
      unifiedEntities: ports.repositories.unifiedEntityRepository,
      embedder: fakeEmbedderOf({ vectorsByText: {} }),
      clock,
      originModel: MODEL,
      promptVersion,
    }),
  });
}

async function originsOf({ ports, sourceId }: { ports: BrainTestPorts; sourceId: string }): Promise<{ windowSha256: string }[]> {
  return ports.graphInspection.edgeOriginWindows({ sourceId });
}

async function edgeKeysOf({ ports }: { ports: BrainTestPorts }): Promise<{ key: string; status: string }[]> {
  const rows = await edgeRows({ ports });
  return rows.map((row) => ({ key: `${row.fromName}>${row.toName}`, status: row.status }));
}

describe('edge origin replacement for a re-run', () => {
  it('leaves no v2 edge beside the v3 ones: one edge per relation and one origin each', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [HELENA_EDGE, V2_ONLY_EDGE] }],
        });
        await rerunWriteOf({
          ports,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: RERUN_WINDOW_SHA256, edges: [HELENA_EDGE, V3_ONLY_EDGE] }],
        });
        expect((await edgeKeysOf({ ports })).map((edge) => edge.key).sort()).toEqual(['Duda>Brisa Tecnologia', 'Helena>Brisa Tecnologia']);
        expect(await originsOf({ ports, sourceId: SOURCE_ID })).toEqual([
          { windowSha256: RERUN_WINDOW_SHA256 },
          { windowSha256: RERUN_WINDOW_SHA256 },
        ]);
      },
    });
  });

  it('keeps an edge the owner accepted or rejected by hand, without this source as its origin', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [V2_ONLY_EDGE] }],
        });
        await ports.graphInspection.setEdgeReview({ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Owner });
        await rerunWriteOf({ ports, chunks: [] });
        expect(await edgeKeysOf({ ports })).toEqual([{ key: 'Caio>Brisa Tecnologia', status: 'accepted' }]);
        expect(await originsOf({ ports, sourceId: SOURCE_ID })).toEqual([]);
      },
    });
  });

  it('deletes an automatically accepted edge that the re-run no longer finds', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [V2_ONLY_EDGE] }],
        });
        await ports.graphInspection.setEdgeReview({ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic });
        await rerunWriteOf({ ports, chunks: [] });
        expect(await edgeKeysOf({ ports })).toEqual([]);
      },
    });
  });

  it('keeps an edge the owner rejected when the re-run finds it again, and does not bring it back as proposed', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        await ports.graphInspection.setEdgeReview({ status: FactStatus.Rejected, reviewOrigin: ReviewOrigin.Owner });
        await rerunWriteOf({ ports, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: RERUN_WINDOW_SHA256, edges: [HELENA_EDGE] }] });
        expect(await edgeKeysOf({ ports })).toEqual([{ key: 'Helena>Brisa Tecnologia', status: 'rejected' }]);
        expect(await originsOf({ ports, sourceId: SOURCE_ID })).toEqual([{ windowSha256: RERUN_WINDOW_SHA256 }]);
      },
    });
  });

  it('keeps the id and status of an automatically accepted edge that the re-run finds again', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        await ports.graphInspection.setEdgeReview({ status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic });
        const rowsBefore = await ports.graphInspection.edgeStatusesById();
        await rerunWriteOf({
          ports,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: RERUN_WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        expect(await ports.graphInspection.edgeStatusesById()).toEqual(rowsBefore);
      },
    });
  });

  it('shows the kind of the latest judgment of a window, so the earlier prompt version does not win', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [HELENA_EDGE] }],
        });
        const judge = (kind: string, promptVersion: string, judgedAt: string) =>
          ports.edgeJobTest.insertJudgment({
            judgment: { sourceId: SOURCE_ID, windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, kind, promptVersion, judgedAt },
          });
        await judge('legal', 'v2', '2026-12-20T10:00:00.000Z');
        await judge('conversation', 'v3', '2026-12-23T10:00:00.000Z');
        const kinds = await ports.edgeJobTest.originKinds();
        expect(kinds).toEqual([{ kind: 'conversation' }]);
      },
    });
  });
});

const RERUN_IDENTITY = { model: MODEL, promptVersion: 'v3' };
const OLD_PROMPT_VERSION = 'v2';
const OLD_CONTENT_SHA256 = 'c'.repeat(64);
const RERUN_AT = NOW;

async function insertDoneJobOf({
  ports,
  sourceId,
  promptVersion,
}: {
  ports: BrainTestPorts;
  sourceId: string;
  promptVersion: string;
}): Promise<void> {
  await ports.edgeJobTest.insertDoneJob({
    job: { sourceId, promptVersion, model: MODEL, at: NOW },
    contentSha256: OLD_CONTENT_SHA256,
  });
}

async function jobCountOf({ ports, promptVersion }: { ports: BrainTestPorts; promptVersion: string }): Promise<number> {
  return ports.edgeJobTest.jobCountByPromptVersion({ promptVersion });
}

async function rerunOf({ ports, limit }: { ports: BrainTestPorts; limit: number }): Promise<{ queued: number; chunksCleared: number }> {
  return rerunEdgeExtractionOf({
    scope: EdgeRerunScope.OlderPrompt,
    edgeJobs: ports.repositories.edgeJobs,
    chunkJudgments: ports.repositories.chunkJudgments,
    unitOfWork: ports.repositories.unitOfWork,
    identity: RERUN_IDENTITY,
    at: RERUN_AT,
    limit,
  });
}

describe('edge re-run under the current prompt version', () => {
  it('queues the source without touching its v2 edges, and swaps them when the v3 job writes', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        const writer = await writerOf({ ports, promptVersion: V2_PROMPT_VERSION });
        await writer.write({
          sourceId: SOURCE_ID,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: FIRST_WINDOW_SHA256, edges: [HELENA_EDGE, V2_ONLY_EDGE] }],
        });
        await insertDoneJobOf({ ports, sourceId: SOURCE_ID, promptVersion: OLD_PROMPT_VERSION });
        expect(await rerunOf({ ports, limit: LARGE_RERUN_LIMIT })).toEqual({ queued: 1, chunksCleared: 0 });
        expect(await jobCountOf({ ports, promptVersion: RERUN_IDENTITY.promptVersion })).toBe(1);
        expect((await edgeKeysOf({ ports })).map((edge) => edge.key).sort()).toEqual(['Caio>Brisa Tecnologia', 'Helena>Brisa Tecnologia']);
        expect(await originsOf({ ports, sourceId: SOURCE_ID })).toEqual([
          { windowSha256: FIRST_WINDOW_SHA256 },
          { windowSha256: FIRST_WINDOW_SHA256 },
        ]);
        await rerunWriteOf({
          ports,
          chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: RERUN_WINDOW_SHA256, edges: [HELENA_EDGE, V3_ONLY_EDGE] }],
        });
        expect((await edgeKeysOf({ ports })).map((edge) => edge.key).sort()).toEqual(['Duda>Brisa Tecnologia', 'Helena>Brisa Tecnologia']);
      },
    });
  });

  it('queues nothing and replaces nothing on a second run', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await insertDoneJobOf({ ports, sourceId: SOURCE_ID, promptVersion: OLD_PROMPT_VERSION });
        await rerunOf({ ports, limit: LARGE_RERUN_LIMIT });
        expect(await rerunOf({ ports, limit: LARGE_RERUN_LIMIT })).toEqual({ queued: 0, chunksCleared: 0 });
        expect(await jobCountOf({ ports, promptVersion: RERUN_IDENTITY.promptVersion })).toBe(1);
      },
    });
  });

  it('leaves a source already done under the current identity alone', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await insertDoneJobOf({ ports, sourceId: SOURCE_ID, promptVersion: RERUN_IDENTITY.promptVersion });
        expect(await rerunOf({ ports, limit: LARGE_RERUN_LIMIT })).toEqual({ queued: 0, chunksCleared: 0 });
      },
    });
  });

  it('never queues more sources than the limit', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports, sourceId: SOURCE_ID });
        await seedSource({ ports, sourceId: OTHER_SOURCE_ID, contentHash: OTHER_CONTENT_HASH });
        await insertDoneJobOf({ ports, sourceId: SOURCE_ID, promptVersion: OLD_PROMPT_VERSION });
        await insertDoneJobOf({ ports, sourceId: OTHER_SOURCE_ID, promptVersion: OLD_PROMPT_VERSION });
        expect(await rerunOf({ ports, limit: 1 })).toEqual({ queued: 1, chunksCleared: 0 });
        expect(await jobCountOf({ ports, promptVersion: RERUN_IDENTITY.promptVersion })).toBe(1);
      },
    });
  });
});

const LARGE_RERUN_LIMIT = 100;

async function insertFailedJobOf({ ports, promptVersion }: { ports: BrainTestPorts; promptVersion: string }): Promise<void> {
  await ports.edgeJobTest.insertFailedJob({
    job: { sourceId: SOURCE_ID, promptVersion, model: MODEL, at: NOW },
    contentSha256: 'd'.repeat(64),
  });
}

function judgmentOf({ windowIndex, stage }: { windowIndex: number; stage: ChunkJudgmentStage }): ChunkJudgment {
  return {
    sourceId: SOURCE_ID,
    windowIndex,
    windowSha256: WINDOW_SHA256,
    kind: ChunkKind.Conversation,
    injectionSignal: false,
    stage,
    model: MODEL,
    promptVersion: V3_PROMPT_VERSION,
    judgedAt: NOW,
  };
}

async function judgmentsKeptOf({ ports }: { ports: BrainTestPorts }): Promise<{ windowIndex: number; stage: string }[]> {
  return ports.edgeJobTest.judgmentStages();
}

describe('edge re-run of the failed jobs', () => {
  it('clears only the full judgments of the chunks with no edge, and requeues the failed job from its first attempt', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await insertFailedJobOf({ ports, promptVersion: V3_PROMPT_VERSION });
        const unitOfWork = ports.repositories.unitOfWork;
        const chunkJudgments = ports.repositories.chunkJudgments;
        await rerunWriteOf({ ports, chunks: [{ windowIndex: WINDOW_INDEX, windowSha256: WINDOW_SHA256, edges: [HELENA_EDGE] }] });
        await unitOfWork.commit({
          operations: [
            chunkJudgments.saveOperation(judgmentOf({ windowIndex: 0, stage: ChunkJudgmentStage.Full })),
            chunkJudgments.saveOperation(judgmentOf({ windowIndex: 1, stage: ChunkJudgmentStage.Full })),
            chunkJudgments.saveOperation(judgmentOf({ windowIndex: 1, stage: ChunkJudgmentStage.Sample })),
          ],
        });
        const result = await rerunEdgeExtractionOf({
          scope: EdgeRerunScope.Failed,
          edgeJobs: ports.repositories.edgeJobs,
          chunkJudgments,
          unitOfWork,
          identity: RERUN_IDENTITY,
          at: RERUN_AT,
          limit: LARGE_RERUN_LIMIT,
        });
        expect(result).toEqual({ queued: 1, chunksCleared: 1 });
        expect(await judgmentsKeptOf({ ports })).toEqual([
          { windowIndex: 0, stage: ChunkJudgmentStage.Full },
          { windowIndex: 1, stage: ChunkJudgmentStage.Sample },
        ]);
        expect(await ports.edgeJobTest.jobProgress()).toEqual([{ state: EdgeJobState.Pending, attempts: 0, lastError: null }]);
      },
    });
  });

  it('leaves the failed jobs of another prompt version alone', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedSource({ ports });
        await insertFailedJobOf({ ports, promptVersion: OLD_PROMPT_VERSION });
        const unitOfWork = ports.repositories.unitOfWork;
        const chunkJudgments = ports.repositories.chunkJudgments;
        await unitOfWork.commit({
          operations: [chunkJudgments.saveOperation(judgmentOf({ windowIndex: 1, stage: ChunkJudgmentStage.Full }))],
        });
        const result = await rerunEdgeExtractionOf({
          scope: EdgeRerunScope.Failed,
          edgeJobs: ports.repositories.edgeJobs,
          chunkJudgments,
          unitOfWork,
          identity: RERUN_IDENTITY,
          at: RERUN_AT,
          limit: LARGE_RERUN_LIMIT,
        });
        expect(result).toEqual({ queued: 0, chunksCleared: 0 });
        expect(await judgmentsKeptOf({ ports })).toEqual([{ windowIndex: 1, stage: ChunkJudgmentStage.Full }]);
      },
    });
  });
});
