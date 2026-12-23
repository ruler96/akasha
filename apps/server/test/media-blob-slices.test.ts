import { MediaBlobOutcomeKind, type MediaBlobReader, type MediaBlobWriter } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { readMediaOf } from '../src/media-extraction-runner';
import { writeMediaOf } from '../src/media-preparation-runner';

const SHA256 = 'e'.repeat(64);
const MIME = 'image/png';
const STORED_SIZE = 3;

describe('media blob slices', () => {
  it('reads whole media through a reader that has no write methods', async () => {
    const bytes = new ArrayBuffer(STORED_SIZE);
    const reader: MediaBlobReader = {
      open: () => Promise.resolve(null),
      read: () => Promise.resolve(bytes),
      readRange: () => Promise.resolve(null),
    };

    expect(await readMediaOf({ blobs: reader })({ sha256: SHA256, range: null })).toBe(bytes);
  });

  it('writes media through a writer that has no read methods', async () => {
    const writer: MediaBlobWriter = {
      write: () => Promise.resolve({ kind: MediaBlobOutcomeKind.Stored, size: STORED_SIZE }),
    };

    await expect(
      writeMediaOf({ blobs: writer })({ sha256: SHA256, mime: MIME, bytes: new ArrayBuffer(STORED_SIZE) }),
    ).resolves.toBeUndefined();
  });
});
