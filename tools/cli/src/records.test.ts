import { ExportRecordKind, MediaJobStatus } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { exportPageSchema, exportRecordSchema } from './records';

const SHA256 = 'a'.repeat(64);

describe('exportRecordSchema', () => {
  it('accepts a media job the server exports', () => {
    const job = {
      record: ExportRecordKind.MediaJob,
      sourceId: 'source-1',
      sha256: SHA256,
      status: MediaJobStatus.Failed,
      attempts: 2,
      lastError: 'Binding AI needs to be run remotely',
      extractedCharacters: null,
      nextAttemptAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T09:00:00.000Z',
    };
    expect(exportRecordSchema.parse(job)).toMatchObject({ record: ExportRecordKind.MediaJob, status: MediaJobStatus.Failed });
  });

  it('accepts a page that mixes media jobs with other records', () => {
    const page = {
      records: [
        {
          record: ExportRecordKind.MediaJob,
          sourceId: 'source-1',
          sha256: SHA256,
          status: MediaJobStatus.Pending,
          attempts: 0,
          lastError: null,
          extractedCharacters: null,
        },
      ],
      nextCursor: null,
      counts: null,
    };
    expect(exportPageSchema.parse(page).records).toHaveLength(1);
  });
});
