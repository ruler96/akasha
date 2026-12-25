import { describe, expect, it } from 'vitest';
import { ArchiveSkipReason } from './archive-port';
import { archivePlanOf } from './archive-plan';
import { MediaMime } from './media-mime';

const JPEG_NAME = 'photo.jpg';
const UNKNOWN_NAME = 'notes.xyz';

function mimeOf({ name }: { name: string }): MediaMime | null {
  return name === JPEG_NAME ? MediaMime.Jpeg : null;
}

describe('archivePlanOf', () => {
  it('plans only the entries with a known media type and keeps their archive index', () => {
    const jpeg = { name: JPEG_NAME, bytes: Buffer.from('a') };
    const plan = archivePlanOf({
      reading: { entries: [{ name: UNKNOWN_NAME, bytes: Buffer.from('b') }, jpeg], skipped: [] },
      mimeOf,
    });
    expect(plan.planned).toEqual([{ entry: jpeg, index: 1, mime: MediaMime.Jpeg }]);
  });

  it('notes the skipped entries and the unsupported ones together', () => {
    const plan = archivePlanOf({
      reading: {
        entries: [{ name: UNKNOWN_NAME, bytes: Buffer.from('b') }],
        skipped: [{ name: '../escape.txt', reason: ArchiveSkipReason.UnsafePath }],
      },
      mimeOf,
    });
    expect(plan.note).toBe(
      `archive entries not indexed: ../escape.txt (${ArchiveSkipReason.UnsafePath}); ${UNKNOWN_NAME} (${ArchiveSkipReason.UnsupportedType})`,
    );
  });

  it('has no note when every entry is indexed', () => {
    const plan = archivePlanOf({ reading: { entries: [{ name: JPEG_NAME, bytes: Buffer.from('a') }], skipped: [] }, mimeOf });
    expect(plan.note).toBeNull();
  });
});
