import { describe, expect, it } from 'vitest';
import { EntityKind, Domain, MediaType, Sensitivity, type IntakeInsert, EntityRole, JOB_INITIAL_ATTEMPTS } from '@akasha/core';
import { createBoxStatement } from '../src/boxes';
import {
  sqlEntityRepository,
  sqlGraphRepository,
  sqlIntakeRepository,
  sqlMediaJobRepository,
  sqlUnitOfWork,
  sqlVerificationRepository,
} from '../src';
import { NOW } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const RESTRICTED_SLUG = 'restricted-work';
const SOURCE_ID = 'source-restricted';
const MEDIA = { sha256: 'restricted-media-sha', mime: 'application/pdf', size: 2048 };
const CONTENT_HASH = 'r'.repeat(64);

async function seededRestrictedBox(): Promise<{ database: NodeSqliteDatabase; boxId: number }> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    createBoxStatement({
      slug: RESTRICTED_SLUG,
      name: RESTRICTED_SLUG,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Public,
      restricted: true,
      at: NOW,
    }),
  ]);
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [RESTRICTED_SLUG] });
  if (box === null) throw new Error('Restricted box not seeded');
  return { database, boxId: box.id };
}

function insertOf({ boxId }: { boxId: number }): IntakeInsert {
  return {
    sourceId: SOURCE_ID,
    mediaType: MediaType.Note,
    contentHash: CONTENT_HASH,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId,
    at: NOW,
    excerpts: [],
    title: 'Restricted',
    occurredAt: null,
    url: null,
    intakeModel: 'test-model',
    injectionSuspected: false,
    divergences: [],
    originalDate: null,
    externalReference: null,
  };
}

async function restrictedSourceOf({ database }: { database: NodeSqliteDatabase }, boxId: number): Promise<void> {
  await sqlUnitOfWork({ database }).commit({ operations: [sqlIntakeRepository({ database }).insertOperation(insertOf({ boxId }))] });
}

describe('restricted box operations', () => {
  it('intake writes the source into the restricted box, which stays restricted', async () => {
    const { database, boxId } = await seededRestrictedBox();
    await restrictedSourceOf({ database }, boxId);
    expect(await database.first({ sql: 'SELECT box_id AS boxId FROM sources WHERE id = ?', params: [SOURCE_ID] })).toEqual({ boxId });
    expect(await database.first({ sql: 'SELECT restricted FROM boxes WHERE id = ?', params: [boxId] })).toEqual({ restricted: 1 });
  });

  it('media job writes stay on the source of the restricted box', async () => {
    const { database, boxId } = await seededRestrictedBox();
    await restrictedSourceOf({ database }, boxId);
    const repository = sqlMediaJobRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlIntakeRepository({ database }).registerMediaOperation({ sha256: MEDIA.sha256, mime: MEDIA.mime, size: MEDIA.size, at: NOW }),
        repository.linkOperation({ sourceId: SOURCE_ID, media: [MEDIA], initialAttempts: JOB_INITIAL_ATTEMPTS, at: NOW }),
      ],
    });
    expect(
      await database.first({
        sql: 'SELECT s.box_id AS boxId, b.restricted AS restricted FROM media_jobs m JOIN sources s ON s.id = m.source_id JOIN boxes b ON b.id = s.box_id WHERE m.source_id = ?',
        params: [SOURCE_ID],
      }),
    ).toEqual({ boxId, restricted: 1 });
  });

  it('verification writes stay on the source of the restricted box', async () => {
    const { database, boxId } = await seededRestrictedBox();
    await restrictedSourceOf({ database }, boxId);
    await sqlUnitOfWork({ database }).commit({
      operations: [sqlVerificationRepository({ database }).requestedOperation({ sourceId: SOURCE_ID, at: NOW })],
    });
    expect(
      await database.first({
        sql: 'SELECT s.box_id AS boxId, b.restricted AS restricted FROM source_verification v JOIN sources s ON s.id = v.source_id JOIN boxes b ON b.id = s.box_id WHERE v.source_id = ?',
        params: [SOURCE_ID],
      }),
    ).toEqual({ boxId, restricted: 1 });
  });

  it('graph writes place the facts and the entities in the restricted box, and the box stays restricted', async () => {
    const { database, boxId } = await seededRestrictedBox();
    await restrictedSourceOf({ database }, boxId);
    const entityName = 'Restricted Person';
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlEntityRepository({ database }).createEntityOperation({
          request: { name: entityName, aliases: [], kind: EntityKind.Person },
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          boxId,
          originSourceId: SOURCE_ID,
          at: NOW,
          mergeCandidates: [],
          role: EntityRole.None,
        }),
        sqlGraphRepository().proposedFactsOperation({
          facts: [{ predicate: 'works_at', object: 'Acme', validFrom: NOW, confidence: 0.9 }],
          entities: [{ name: entityName, reference: { name: entityName, boxId } }],
          model: 'test-model',
          sourceId: SOURCE_ID,
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          boxId,
        }),
      ],
    });
    expect(await database.all({ sql: 'SELECT box_id AS boxId FROM facts_unified WHERE source_id = ?', params: [SOURCE_ID] })).toEqual([
      { boxId },
    ]);
    expect(await database.all({ sql: 'SELECT box_id AS boxId FROM entity_names WHERE name = ?', params: [entityName] })).toEqual([
      { boxId },
    ]);
  });
});
