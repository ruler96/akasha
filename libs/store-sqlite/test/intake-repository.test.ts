import { describe, expect, it } from 'vitest';
import { Domain, MediaType, segmentsOf, Sensitivity } from '@akasha/core';
import { sqlIntakeRepository } from '../src/intake-repository';
import { sqlUnitOfWork } from '../src/unit-of-work';
import { boxIdOf, NOW, sourceStatements, WORK_SOURCE, HEALTH_SOURCE } from '../../core/test/graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const NEW_SOURCE_ID = 'source-new';
const NEW_TEXT = 'Maria prefers Tuesday calls';
const NEW_BOX_ID = boxIdOf({ source: { domain: Domain.Work, sensitivity: Sensitivity.Public } });
const MEDIA = { sha256: 'media-sha-2', mime: 'application/pdf', size: 512 };

async function seeded(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction(sourceStatements({ source: WORK_SOURCE }));
  return database;
}

function insertOf({ sourceId }: { sourceId: string }) {
  return {
    sourceId,
    mediaType: MediaType.Note,
    contentHash: `hash-${sourceId}`,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId: NEW_BOX_ID,
    at: NOW,
    excerpts: segmentsOf({ text: NEW_TEXT }),
    title: sourceId,
    occurredAt: null,
    url: null,
    intakeModel: 'test',
    injectionSuspected: false,
    divergences: [],
    originalDate: null,
    externalReference: null,
  };
}

function sourceIdsOf({ database }: { database: NodeSqliteDatabase }): Promise<{ id: string; supersededBy: string | null }[]> {
  return database.all({ sql: 'SELECT id, superseded_by AS supersededBy FROM sources ORDER BY id', params: [] });
}

describe('intake repository operations', () => {
  it('insertOperation writes the source and its excerpt chunks in one commit', async () => {
    const database = await seeded();
    const repository = sqlIntakeRepository({ database });
    await sqlUnitOfWork({ database }).commit({ operations: [repository.insertOperation(insertOf({ sourceId: NEW_SOURCE_ID }))] });
    expect(await sourceIdsOf({ database })).toContainEqual({ id: NEW_SOURCE_ID, supersededBy: null });
    expect(
      await database.all({ sql: 'SELECT source_id AS sourceId FROM enrichment_queue WHERE source_id = ?', params: [NEW_SOURCE_ID] }),
    ).toEqual([{ sourceId: NEW_SOURCE_ID }]);
  });

  it('supersedeOperation marks the previous source as superseded', async () => {
    const database = await seeded();
    await sqlUnitOfWork({ database }).commit({
      operations: [sqlIntakeRepository({ database }).supersedeOperation({ previousSourceId: WORK_SOURCE.id, sourceId: NEW_SOURCE_ID })],
    });
    expect(await database.all({ sql: 'SELECT superseded_by AS supersededBy FROM sources WHERE id = ?', params: [WORK_SOURCE.id] })).toEqual(
      [{ supersededBy: NEW_SOURCE_ID }],
    );
  });

  it('registerMediaOperation records the media once', async () => {
    const database = await seeded();
    const repository = sqlIntakeRepository({ database });
    const unitOfWork = sqlUnitOfWork({ database });
    await unitOfWork.commit({ operations: [repository.registerMediaOperation({ ...MEDIA, at: NOW })] });
    await unitOfWork.commit({ operations: [repository.registerMediaOperation({ ...MEDIA, at: NOW })] });
    expect(await database.all({ sql: 'SELECT sha256 FROM media', params: [] })).toEqual([{ sha256: MEDIA.sha256 }]);
  });

  it('sourceTextOf reads the queued text with its box and verification state', async () => {
    const database = await seeded();
    const row = await sqlIntakeRepository({ database }).sourceTextOf({ sourceId: WORK_SOURCE.id });
    expect(row).toMatchObject({ sourceId: WORK_SOURCE.id, text: WORK_SOURCE.text, domain: WORK_SOURCE.domain, isVerificationRequested: 0 });
  });

  it('appendTextOperation appends the block to the queued text', async () => {
    const database = await seeded();
    await sqlUnitOfWork({ database }).commit({
      operations: [sqlIntakeRepository({ database }).appendTextOperation({ sourceId: WORK_SOURCE.id, text: '\n[media x] added' })],
    });
    expect(await database.all({ sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?', params: [WORK_SOURCE.id] })).toEqual([
      { text: `${WORK_SOURCE.text}\n[media x] added` },
    ]);
  });

  it('clearChunksOperation drops the chunks of a source and indexExcerptsOperation adds them back', async () => {
    const database = await seeded();
    const repository = sqlIntakeRepository({ database });
    const unitOfWork = sqlUnitOfWork({ database });
    const chunkCountOf = async () =>
      (
        await database.all<{ sourceId: string }>({
          sql: 'SELECT source_id AS sourceId FROM source_chunks WHERE source_id = ?',
          params: [WORK_SOURCE.id],
        })
      ).length;
    const before = await chunkCountOf();
    await unitOfWork.commit({ operations: [repository.clearChunksOperation({ sourceId: WORK_SOURCE.id })] });
    expect(await chunkCountOf()).toBe(0);
    await unitOfWork.commit({
      operations: [
        repository.indexExcerptsOperation({
          sourceId: WORK_SOURCE.id,
          excerpts: segmentsOf({ text: WORK_SOURCE.text }),
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId: boxIdOf({ source: WORK_SOURCE }),
        }),
      ],
    });
    expect(await chunkCountOf()).toBe(before);
  });

  it('sourceIdByHash finds the source of a content hash inside one box only', async () => {
    const database = await seeded();
    const repository = sqlIntakeRepository({ database });
    const contentHash = await database.first<{ hash: string; boxId: number }>({
      sql: 'SELECT content_hash AS hash, box_id AS boxId FROM sources WHERE id = ?',
      params: [WORK_SOURCE.id],
    });
    if (contentHash === null) throw new Error('seeded source missing');
    expect(await repository.sourceIdByHash({ contentHash: contentHash.hash, boxId: contentHash.boxId })).toBe(WORK_SOURCE.id);
    expect(await repository.sourceIdByHash({ contentHash: contentHash.hash, boxId: contentHash.boxId + 1 })).toBeNull();
  });

  it('sourceIdByParentHash finds a part of one parent by its content hash', async () => {
    const database = await seeded();
    const repository = sqlIntakeRepository({ database });
    await database.transaction(sourceStatements({ source: HEALTH_SOURCE }));
    await database.run({
      sql: 'UPDATE sources SET part_of_source_id = ?, part_index = 1 WHERE id = ?',
      params: [HEALTH_SOURCE.id, WORK_SOURCE.id],
    });
    const hash = await database.first<{ hash: string }>({
      sql: 'SELECT content_hash AS hash FROM sources WHERE id = ?',
      params: [WORK_SOURCE.id],
    });
    if (hash === null) throw new Error('seeded source missing');
    expect(await repository.sourceIdByParentHash({ parentId: HEALTH_SOURCE.id, contentHash: hash.hash })).toBe(WORK_SOURCE.id);
    expect(await repository.sourceIdByParentHash({ parentId: 'other-parent', contentHash: hash.hash })).toBeNull();
  });
});

describe('sqlIntakeRepository sourceIdByHash', () => {
  it('finds a source by content hash only in the exact box', async () => {
    const database = await seeded();
    const row = await database.first<{ contentHash: string }>({
      sql: 'SELECT content_hash AS contentHash FROM sources WHERE id = ?',
      params: [WORK_SOURCE.id],
    });
    if (row === null) throw new Error('Source not seeded');
    const repository = sqlIntakeRepository({ database });
    const otherBoxId = boxIdOf({ source: { domain: Domain.Work, sensitivity: Sensitivity.Secret } });
    expect(await repository.sourceIdByHash({ contentHash: row.contentHash, boxId: boxIdOf({ source: WORK_SOURCE }) })).toBe(WORK_SOURCE.id);
    expect(await repository.sourceIdByHash({ contentHash: row.contentHash, boxId: otherBoxId })).toBeNull();
  });
});
