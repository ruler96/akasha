import { describe, expect, it } from 'vitest';
import { KEYFRAME_INTERVAL_SECONDS, KEYFRAME_MAX_COUNT } from './constants';
import { gifFrameIndicesOf, keyframeTimesOf, tileBandsOf } from './media-rendition-rules';

const ONE_MINUTE_SECONDS = 60;
const LONG_DURATION_SECONDS = 3_000;
const HEIGHT = 1000;
const BAND_COUNT = 3;

describe('keyframeTimesOf', () => {
  it('takes one frame every interval for a short video', () => {
    expect(keyframeTimesOf({ durationSeconds: ONE_MINUTE_SECONDS + 15 })).toEqual([
      0,
      KEYFRAME_INTERVAL_SECONDS,
      2 * KEYFRAME_INTERVAL_SECONDS,
    ]);
  });

  it('keeps no frame within a second of the end, where a seek decodes nothing', () => {
    expect(keyframeTimesOf({ durationSeconds: 120.046 })).toEqual([0, 30, 60, 90]);
    expect(keyframeTimesOf({ durationSeconds: 120.013 })).toEqual([0, 30, 60, 90]);
    expect(keyframeTimesOf({ durationSeconds: 180.025 })).toEqual([0, 30, 60, 90, 120, 150]);
  });

  it('spreads the frames evenly and caps them when the video is long', () => {
    const times = keyframeTimesOf({ durationSeconds: LONG_DURATION_SECONDS });
    expect(times).toHaveLength(KEYFRAME_MAX_COUNT);
    expect(times[1]).toBe(LONG_DURATION_SECONDS / KEYFRAME_MAX_COUNT);
    expect(times.at(-1)).toBeLessThan(LONG_DURATION_SECONDS);
  });
});

describe('gifFrameIndicesOf', () => {
  it('keeps every frame when the gif has no more than the maximum', () => {
    expect(gifFrameIndicesOf({ frameCount: 3, maxFrames: 4 })).toEqual([0, 1, 2]);
  });

  it('spreads the kept frames evenly across the whole gif when it has more', () => {
    expect(gifFrameIndicesOf({ frameCount: 10, maxFrames: 4 })).toEqual([0, 2, 5, 7]);
  });
});

describe('tileBandsOf', () => {
  it('cuts the height into the bands with 10 percent of a band shared between neighbours', () => {
    expect(tileBandsOf({ height: HEIGHT, bandCount: BAND_COUNT })).toEqual([
      { top: 0, bottom: 350 },
      { top: 316, bottom: 684 },
      { top: 650, bottom: HEIGHT },
    ]);
  });

  it('keeps one band that covers the whole height when asked for one', () => {
    expect(tileBandsOf({ height: HEIGHT, bandCount: 1 })).toEqual([{ top: 0, bottom: HEIGHT }]);
  });
});
