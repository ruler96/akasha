import { exportRecordSchema } from '@akasha/client';
import { CURRENT_EXPORT_FORMAT, Domain, ExportRecordKind, FactStatus, MediaType, Sensitivity } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { buildExportFiles } from './export-files';
import { EntityNotInExportError } from './markdown';

const SHA256 = 'a'.repeat(64);
const TIMESTAMP = '2026-12-18T09:00:00.000Z';
const MISSING_ENTITY_ID = 10;

describe('export files', () => {
  it('reports the entity of a fact whose entity is not in the export', () => {
    const records = [
      exportRecordSchema.parse({
        record: ExportRecordKind.Box,
        id: 1,
        slug: 'work',
        name: 'Work',
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Public,
        restricted: 0,
        createdAt: TIMESTAMP,
        archivedAt: null,
      }),
      exportRecordSchema.parse({
        record: ExportRecordKind.Source,
        id: 'source-1',
        mediaType: MediaType.Note,
        contentHash: SHA256,
        ingestedAt: TIMESTAMP,
        domain: Domain.Work,
        sensitivity: Sensitivity.Public,
        boxId: 1,
        injectionSuspected: 0,
        title: 'Note',
        occurredAt: null,
        url: null,
        originalDate: null,
        externalReference: null,
        supersededBy: null,
        partOfSourceId: null,
        partIndex: null,
        text: null,
      }),
      exportRecordSchema.parse({
        record: ExportRecordKind.Fact,
        id: 1,
        subjectEntityId: MISSING_ENTITY_ID,
        predicate: 'works_at',
        objectText: 'Acme',
        validFrom: TIMESTAMP,
        validTo: null,
        confidence: 0.9,
        status: FactStatus.Accepted,
        sourceId: 'source-1',
      }),
    ];
    expect(() => buildExportFiles({ format: CURRENT_EXPORT_FORMAT, records })).toThrow(
      expect.objectContaining({ entityId: MISSING_ENTITY_ID }),
    );
  });
});
