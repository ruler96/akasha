import { describe, expect, it } from 'vitest';
import { MEDIA_IMAGE_TOO_SMALL_MESSAGE, MEDIA_VISION_MIN_DIMENSION_PIXELS } from './constants';
import { imageDimensionsOf, imageTooSmallReasonOf } from './image-dimensions';

const pngHeaderOf = ({ width, height }: { width: number; height: number }): Uint8Array => {
  const header = new Uint8Array(24);
  header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(header.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return header;
};

describe('imageDimensionsOf', () => {
  it('reads the size of a PNG from its IHDR chunk', () => {
    expect(imageDimensionsOf({ bytes: pngHeaderOf({ width: 16, height: 9 }) })).toEqual({ width: 16, height: 9 });
  });

  it('reads the size of a JPEG from its start of frame segment, after other segments', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x20, 0x03]);
    expect(imageDimensionsOf({ bytes: jpeg })).toEqual({ width: 32, height: 16 });
  });

  it('answers null for formats it does not read and for truncated headers', () => {
    expect(imageDimensionsOf({ bytes: new TextEncoder().encode('GIF89a......') })).toBeNull();
    expect(imageDimensionsOf({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xc0]) })).toBeNull();
  });
});

describe('imageTooSmallReasonOf', () => {
  it('returns null when the image is null or at least the vision minimum on its short side', () => {
    expect(imageTooSmallReasonOf({ dimensions: null })).toBeNull();
    expect(imageTooSmallReasonOf({ dimensions: { width: 100, height: MEDIA_VISION_MIN_DIMENSION_PIXELS } })).toBeNull();
  });

  it('names the size of an image below the vision minimum on its short side', () => {
    expect(imageTooSmallReasonOf({ dimensions: { width: 1, height: 1 } })).toBe(`${MEDIA_IMAGE_TOO_SMALL_MESSAGE} (1x1)`);
  });
});
