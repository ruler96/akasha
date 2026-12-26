import { describe, expect, it } from 'vitest';
import { KEYFRAME_INTERVAL_SECONDS, KEYFRAME_MAX_COUNT } from './constants';
import {
  gifFrameIndicesOf,
  isScannedPage,
  keyframeTimesOf,
  pdfBatchRangeOf,
  pdfNextPageOf,
  repeatedFramePathsOf,
  scannedBatchOf,
  TextPartStep,
  textPartStepOf,
  tileBandsOf,
} from './media-rendition-rules';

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

describe('repeatedFramePathsOf', () => {
  it('keeps the first frame of each digest and lists the later repeats', () => {
    const frames = [
      { path: 'a.jpg', digest: 'one' },
      { path: 'b.jpg', digest: 'two' },
      { path: 'c.jpg', digest: 'one' },
      { path: 'd.jpg', digest: 'one' },
    ];
    expect(repeatedFramePathsOf({ frames })).toEqual(['c.jpg', 'd.jpg']);
  });

  it('lists nothing when every frame differs', () => {
    expect(
      repeatedFramePathsOf({
        frames: [
          { path: 'a.jpg', digest: 'one' },
          { path: 'b.jpg', digest: 'two' },
        ],
      }),
    ).toEqual([]);
  });
});

describe('pdfBatchRangeOf and pdfNextPageOf', () => {
  it('ends the batch at the last page of a short document', () => {
    expect(pdfBatchRangeOf({ pageCount: 3, firstPage: 1, batchPages: 50 })).toEqual({ firstPage: 1, lastPage: 3 });
  });

  it('ends the batch after the batch size inside a long document', () => {
    expect(pdfBatchRangeOf({ pageCount: 120, firstPage: 51, batchPages: 50 })).toEqual({ firstPage: 51, lastPage: 100 });
  });

  it('points at the page after the rendered ones, or at nothing past the end', () => {
    expect(pdfNextPageOf({ firstPage: 1, renderedCount: 50, pageCount: 120 })).toBe(51);
    expect(pdfNextPageOf({ firstPage: 101, renderedCount: 20, pageCount: 120 })).toBeNull();
  });
});

describe('scanned pages', () => {
  it('treats a page with only whitespace as scanned', () => {
    expect(isScannedPage({ pageText: ' \n\t ' })).toBe(true);
    expect(isScannedPage({ pageText: 'Recibo' })).toBe(false);
  });

  it('renders the scanned pages from the first page of the batch and points at the next one', () => {
    expect(scannedBatchOf({ scannedPageNumbers: [2, 4, 6, 8], fromPage: 3, batchPages: 2 })).toEqual({
      renderedPages: [4, 6],
      nextPage: 8,
    });
  });

  it('has no next page when the batch reaches the last scanned page', () => {
    expect(scannedBatchOf({ scannedPageNumbers: [2, 4], fromPage: 1, batchPages: 2 })).toEqual({ renderedPages: [2, 4], nextPage: null });
  });
});

describe('textPartStepOf', () => {
  it('appends while the part stays inside the ceiling, flushes when it would pass it, and refuses a page over it', () => {
    expect(textPartStepOf({ partBytes: 40, pageBytes: 60, ceilingBytes: 100 })).toBe(TextPartStep.Append);
    expect(textPartStepOf({ partBytes: 41, pageBytes: 60, ceilingBytes: 100 })).toBe(TextPartStep.Flush);
    expect(textPartStepOf({ partBytes: 0, pageBytes: 101, ceilingBytes: 100 })).toBe(TextPartStep.OverCeiling);
  });
});
