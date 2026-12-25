import { DATABASE_FALSE, Domain, HandoffAttachmentMime, Sensitivity, type NewHandoff } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createBoxStatement } from '../../src/adapters/boxes';
import { sqlHandoffAttachmentRepository, sqlHandoffRepository, sqlUnitOfWork } from '../../src';
import { NodeSqliteDatabase } from './node-sqlite-database';

const NOW = '2026-12-20T10:00:00.000Z';
const BOX = 'work-attachments';
const SHA_ONE = 'a'.repeat(64);
const SHA_TWO = 'b'.repeat(64);

async function seededDatabase(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    createBoxStatement({
      slug: BOX,
      name: BOX,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: false,
      at: NOW,
    }),
  ]);
  return database;
}

function newHandoffOf({ boxId }: { boxId: number }): NewHandoff {
  return {
    title: 'Attachment store',
    goal: 'Keep attachments apart from memory',
    currentState: 'Repository written',
    decisions: JSON.stringify([]),
    nextSteps: JSON.stringify([]),
    openQuestions: JSON.stringify([]),
    sourceIds: JSON.stringify([]),
    model: 'store-test',
    targetHint: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId,
    injectionSuspected: DATABASE_FALSE,
    createdAt: NOW,
  };
}

async function setUpHandoff(database: NodeSqliteDatabase): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX] });
  if (row === null) throw new Error('Box not seeded');
  return sqlHandoffRepository({ database }).insertHandoff({ handoff: newHandoffOf({ boxId: row.id }) });
}

describe('sqlHandoffAttachmentRepository', () => {
  it('stores the attachments of a handoff, and returns them in order with their metadata', async () => {
    const database = await seededDatabase();
    const handoffId = await setUpHandoff(database);
    const repository = sqlHandoffAttachmentRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.insertAttachmentsOperation({
          handoffId,
          attachments: [
            { sha256: SHA_ONE, name: 'notes.md', mime: HandoffAttachmentMime.Markdown, bytes: 12 },
            { sha256: SHA_TWO, name: 'scan.pdf', mime: HandoffAttachmentMime.Pdf, bytes: 99 },
          ],
          at: NOW,
        }),
      ],
    });

    const stored = await repository.attachments({ handoffId });

    expect(
      stored.map(({ name, mime, bytes, sha256, handoffId: owner, createdAt }) => ({ name, mime, bytes, sha256, owner, createdAt })),
    ).toEqual([
      { name: 'notes.md', mime: HandoffAttachmentMime.Markdown, bytes: 12, sha256: SHA_ONE, owner: handoffId, createdAt: NOW },
      { name: 'scan.pdf', mime: HandoffAttachmentMime.Pdf, bytes: 99, sha256: SHA_TWO, owner: handoffId, createdAt: NOW },
    ]);
  });

  it('keeps one row per sha256 within a handoff', async () => {
    const database = await seededDatabase();
    const handoffId = await setUpHandoff(database);
    const repository = sqlHandoffAttachmentRepository({ database });
    const attachment = { sha256: SHA_ONE, name: 'notes.md', mime: HandoffAttachmentMime.Markdown, bytes: 12 };
    await sqlUnitOfWork({ database }).commit({
      operations: [repository.insertAttachmentsOperation({ handoffId, attachments: [attachment], at: NOW })],
    });

    const insertTwice = sqlUnitOfWork({ database }).commit({
      operations: [repository.insertAttachmentsOperation({ handoffId, attachments: [attachment], at: NOW })],
    });

    await expect(insertTwice).rejects.toThrow();
    expect(await repository.attachments({ handoffId })).toHaveLength(1);
  });

  it('records reads per pickup and keeps the furthest point and the done flag', async () => {
    const database = await seededDatabase();
    const handoffId = await setUpHandoff(database);
    const handoffs = sqlHandoffRepository({ database });
    const repository = sqlHandoffAttachmentRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.insertAttachmentsOperation({
          handoffId,
          attachments: [{ sha256: SHA_ONE, name: 'a.txt', mime: HandoffAttachmentMime.PlainText, bytes: 10 }],
          at: NOW,
        }),
      ],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [handoffs.recordPickupOperation({ handoffId, model: 'reader', at: NOW, keep: 20 })],
    });
    const pickupId = await repository.latestPickupId({ handoffId });
    const [attachment] = await repository.attachments({ handoffId });
    if (pickupId === null || attachment === undefined) throw new Error('Pickup or attachment not stored');

    await sqlUnitOfWork({ database }).commit({
      operations: [repository.recordReadOperation({ pickupId, attachmentId: attachment.id, bytesRead: 6, done: false })],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [repository.recordReadOperation({ pickupId, attachmentId: attachment.id, bytesRead: 10, done: true })],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [repository.recordReadOperation({ pickupId, attachmentId: attachment.id, bytesRead: 3, done: false })],
    });

    expect(await repository.reads({ handoffId })).toEqual([{ pickupId, attachmentId: attachment.id, bytesRead: 10, done: true }]);
  });

  it('deletes the attachments and their reads of one handoff only', async () => {
    const database = await seededDatabase();
    const handoffId = await setUpHandoff(database);
    const otherHandoffId = await setUpHandoff(database);
    const repository = sqlHandoffAttachmentRepository({ database });
    const attachment = { sha256: SHA_ONE, name: 'a.txt', mime: HandoffAttachmentMime.PlainText, bytes: 10 };
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.insertAttachmentsOperation({ handoffId, attachments: [attachment], at: NOW }),
        repository.insertAttachmentsOperation({ handoffId: otherHandoffId, attachments: [attachment], at: NOW }),
      ],
    });

    await sqlUnitOfWork({ database }).commit({ operations: [repository.deleteOperation({ handoffId })] });

    expect(await repository.attachments({ handoffId })).toEqual([]);
    expect(await repository.attachments({ handoffId: otherHandoffId })).toHaveLength(1);
  });
});
