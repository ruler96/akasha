import { describe, expect, it } from 'vitest';
import { MediaMime, mediaMimeOf } from './media-mime';

describe('mediaMimeOf', () => {
  it('maps a known extension to its mime', () => {
    expect(mediaMimeOf({ extension: '.jpg' })).toBe(MediaMime.Jpeg);
  });

  it('ignores the case of the extension', () => {
    expect(mediaMimeOf({ extension: '.JPG' })).toBe(MediaMime.Jpeg);
  });

  it('returns null for an extension without a mime', () => {
    expect(mediaMimeOf({ extension: '.exe' })).toBeNull();
  });
});
