import { describe, expect, it } from 'vitest';
import { TILES_MAX_BAND_COUNT } from './constants';
import { isTilesRequest, startRequestGuardOf } from './media-rules';

const isStartRequest = startRequestGuardOf({ firstPage: 1 });
const VALID_START = { mime: 'video/mp4', size: 10, extractText: false, fromPage: 1 };
const VALID_TILES = { mime: 'image/png', size: 10, bandCount: 2 };

describe('isStartRequest', () => {
  it('accepts a complete request', () => {
    expect(isStartRequest(VALID_START)).toBe(true);
  });

  it.each([
    null,
    'text',
    { ...VALID_START, size: -1 },
    { ...VALID_START, size: 1.5 },
    { ...VALID_START, fromPage: 0 },
    { ...VALID_START, extractText: 'yes' },
  ])('rejects %j', (value) => {
    expect(isStartRequest(value)).toBe(false);
  });
});

describe('isTilesRequest', () => {
  it('accepts a request inside the band limit', () => {
    expect(isTilesRequest({ ...VALID_TILES, bandCount: TILES_MAX_BAND_COUNT })).toBe(true);
  });

  it.each([0, -1, 1.5, TILES_MAX_BAND_COUNT + 1])('rejects band count %j', (bandCount) => {
    expect(isTilesRequest({ ...VALID_TILES, bandCount })).toBe(false);
  });
});
