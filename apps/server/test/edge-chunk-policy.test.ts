import {
  AgentRole,
  ChunkKind,
  Domain,
  FactStatus,
  RelationKind,
  Sensitivity,
  Tool,
  VerificationLanguage,
  constantOwnerTimeZoneOf,
  systemClock,
} from '@akasha/core';
import { sqlChunkJudgmentRepository, sqlEdgeChunkOriginRepository, sqlSpendLedger, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { OWNER_IGNORED_CHUNK_KINDS_KEY } from '../src/constants';
import { runChunkEdgeSlice } from '../src/chunk-edge-runner';
import { sha256Hex } from '../src/sha256-hex';
import { FAKE_MODEL, FAKE_PROMPT_VERSION, storedIgnoredKindsOf, storedJudgmentPolicyOf } from './chunk-judgment-fakes';
import { edgeSourceReaderOf } from '../src/edge-source-reader';
import { queryBrain, withBrain } from './brain';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';
import { testRandom } from './system-random';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const DEFAULT_IGNORED = [ChunkKind.Code, ChunkKind.Template, ChunkKind.TechnicalSpec];
const FRIEND = { relation: RelationKind.Friend, other: 'Paulo Reis' };
const WORKS_WITH = { relation: RelationKind.WorksWith, other: 'Dora Nunes' };

type Relationship = { relation: string; other: string };
type Origin = { edgeId: number; kind: ChunkKind; injectionSignal: boolean };

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<unknown> {
  const response = await callTool({ token, name, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response);
}

async function edgeIdOf({ relation }: { relation: string }): Promise<number> {
  const rows = await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM edges WHERE relation = ?', params: [relation] });
  return Number(rows[0]?.id);
}

async function edgeCount(): Promise<number> {
  const rows = await queryBrain({ owner: primaryOwner(), sql: 'SELECT COUNT(*) AS count FROM edges', params: [] });
  return Number(rows[0]?.count);
}

async function seedAcceptedRelationships({ token }: { token: string }): Promise<void> {
  await call({ token, name: Tool.CreateBox, args: CAREER });
  await call({
    token,
    name: Tool.Remember,
    args: {
      sourceType: 'note',
      title: 'Careers',
      model: 'test',
      text: 'Marta Dias and Paulo Reis are friends, and Paulo works with Dora Nunes',
      box: CAREER.slug,
      domain: CAREER.domain,
      sensitivity: CAREER.sensitivity,
      classification: {
        people: ['Marta Dias', 'Paulo Reis', 'Dora Nunes'].map((name) => ({ canonical: name, mention: name })),
        dates: [],
        commitments: [],
        facts: [],
        relationships: [
          { from: 'Marta Dias', relation: RelationKind.Friend, to: 'Paulo Reis', validFrom: '2024-01-01', confidence: 0.9, evidence: 'e' },
          {
            from: 'Paulo Reis',
            relation: RelationKind.WorksWith,
            to: 'Dora Nunes',
            validFrom: '2024-01-01',
            confidence: 0.9,
            evidence: 'e',
          },
        ],
      },
    },
  });
  const rows = await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM edges ORDER BY id', params: [] });
  for (const row of rows) {
    await call({ token, name: Tool.ReviewRelationship, args: { edgeId: Number(row.id), verdict: FactStatus.Accepted } });
  }
}

async function recordOrigins({ origins }: { origins: Origin[] }): Promise<void> {
  await withBrain({
    owner: primaryOwner(),
    work: async (database) => {
      const originRepository = sqlEdgeChunkOriginRepository();
      const operations = await Promise.all(
        origins.map(async (origin) => {
          const row = await database.first<{ sourceId: string }>({
            sql: 'SELECT source_id AS sourceId FROM edges WHERE id = ?',
            params: [origin.edgeId],
          });
          return originRepository.addOperation({
            edgeId: origin.edgeId,
            sourceId: String(row?.sourceId),
            windowIndex: 0,
            kind: origin.kind,
            injectionSignal: origin.injectionSignal,
          });
        }),
      );
      await sqlUnitOfWork({ database }).commit({ operations });
    },
  });
}

async function neighborsOf({ token, entity }: { token: string; entity: string }): Promise<Relationship[]> {
  const content = (await call({ token, name: Tool.Neighbors, args: { box: CAREER.slug, entity } })) as {
    neighbors: Relationship[];
  };
  return content.neighbors.map(({ relation, other }) => ({ relation, other }));
}

async function pathFound({ token, from, to }: { token: string; from: string; to: string }): Promise<boolean> {
  return ((await call({ token, name: Tool.Path, args: { box: CAREER.slug, from, to } })) as { found: boolean }).found;
}

async function timelineOf({ token, entity, other }: { token: string; entity: string; other: string }): Promise<Relationship[]> {
  const content = (await call({ token, name: Tool.RelationshipTimeline, args: { box: CAREER.slug, entity, other } })) as {
    relationships: Relationship[];
  };
  return content.relationships.map(({ relation, other: name }) => ({ relation, other: name }));
}

async function runExtractionSlice(): Promise<number> {
  const extractions: string[] = [];
  await withBrain({
    owner: primaryOwner(),
    work: async (database, storage, repositories) => {
      await runChunkEdgeSlice({
        language: VerificationLanguage.Portuguese,
        judge: { judge: async () => ({ kind: ChunkKind.Code, costUsd: 0 }) },
        judgeIdentity: JUDGE_IDENTITY,
        extractionIdentity: JUDGE_IDENTITY,
        unitOfWork: sqlUnitOfWork({ database }),
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
        ownerEdgeCeiling: { current: async () => Sensitivity.Personal },
        ownerIgnoredChunkKinds: storedIgnoredKindsOf({ storage }),
        judgments: sqlChunkJudgmentRepository({ database }),
        judgmentPolicy: storedJudgmentPolicyOf({ storage }),
        windowSha256Of: ({ text }) => sha256Hex({ text }),
        edgeJobs: repositories.edgeJobs,
        spendLedger: sqlSpendLedger({ database }),
        extractor: {
          extract: async ({ text }) => {
            extractions.push(text);
            return { kind: ChunkKind.Code, edges: [], costUsd: 0 };
          },
        },
        sources: edgeSourceReaderOf({ intakeRepository: repositories.intakeRepository }),
        writer: { write: async () => undefined },
        clock: systemClock,
        random: testRandom,
        pause: async () => undefined,
      });
    },
  });
  return extractions.length;
}

const JUDGE_IDENTITY = { model: FAKE_MODEL, promptVersion: FAKE_PROMPT_VERSION };

describe('hiding edges of ignored chunk kinds', () => {
  it('hides an edge whose origin is an ignored kind from every edge read, and shows it again when un-ignored', async () => {
    const token = await ownerToken();
    await seedAcceptedRelationships({ token });
    const friendEdgeId = await edgeIdOf({ relation: RelationKind.Friend });
    await recordOrigins({ origins: [{ edgeId: friendEdgeId, kind: ChunkKind.Code, injectionSignal: false }] });
    const storedCount = await edgeCount();

    expect(await neighborsOf({ token, entity: 'Marta Dias' })).toEqual([]);
    expect(await neighborsOf({ token, entity: 'Paulo Reis' })).toEqual([WORKS_WITH]);
    expect(await pathFound({ token, from: 'Marta Dias', to: 'Dora Nunes' })).toBe(false);
    expect(await timelineOf({ token, entity: 'Marta Dias', other: 'Paulo Reis' })).toEqual([]);
    expect(await edgeCount()).toBe(storedCount);

    await call({ token, name: Tool.SetIgnoredChunkKinds, args: { kinds: [] } });

    expect(await neighborsOf({ token, entity: 'Marta Dias' })).toEqual([FRIEND]);
    expect(await pathFound({ token, from: 'Marta Dias', to: 'Dora Nunes' })).toBe(true);
    expect(await timelineOf({ token, entity: 'Marta Dias', other: 'Paulo Reis' })).toEqual([FRIEND]);
    expect(await edgeCount()).toBe(storedCount);
  });

  it('hides a flagged chunk as manipulation-attempt only when the owner ignores that kind', async () => {
    const token = await ownerToken();
    await seedAcceptedRelationships({ token });
    const friendEdgeId = await edgeIdOf({ relation: RelationKind.Friend });
    await recordOrigins({ origins: [{ edgeId: friendEdgeId, kind: ChunkKind.Code, injectionSignal: true }] });

    await call({ token, name: Tool.SetIgnoredChunkKinds, args: { kinds: [] } });
    expect(await neighborsOf({ token, entity: 'Marta Dias' })).toEqual([FRIEND]);

    await call({ token, name: Tool.SetIgnoredChunkKinds, args: { kinds: [ChunkKind.ManipulationAttempt] } });
    expect(await neighborsOf({ token, entity: 'Marta Dias' })).toEqual([]);
  });

  it('stores the explicit default policy in the owner storage the adapter reads', async () => {
    const token = await ownerToken();
    await seedAcceptedRelationships({ token });
    const stored = await withBrain({
      owner: primaryOwner(),
      work: (_database, storage) => storage.get<ChunkKind[]>(OWNER_IGNORED_CHUNK_KINDS_KEY),
    });
    expect(stored).toEqual(DEFAULT_IGNORED);
  });

  it('refuses a kind outside the closed set and changes nothing', async () => {
    const token = await ownerToken();
    await seedAcceptedRelationships({ token });
    const response = await callTool({ token, name: Tool.SetIgnoredChunkKinds, args: { kinds: ['gossip'] } });
    expect(toolError(response)).not.toBeNull();
  });

  it('extracts only the newly visible chunk when the owner un-ignores a kind', async () => {
    const token = await ownerToken();
    await seedAcceptedRelationships({ token });
    const friendEdgeId = await edgeIdOf({ relation: RelationKind.Friend });
    await recordOrigins({ origins: [{ edgeId: friendEdgeId, kind: ChunkKind.Code, injectionSignal: false }] });
    await runExtractionSlice();

    await call({ token, name: Tool.SetIgnoredChunkKinds, args: { kinds: [] } });

    expect(await runExtractionSlice()).toBe(1);
    expect(await neighborsOf({ token, entity: 'Marta Dias' })).toEqual([FRIEND]);
  });
});
