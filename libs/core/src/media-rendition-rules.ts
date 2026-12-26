import type { BandBounds, FrameDigest, PdfBatchRange, ScannedBatch } from './types/media-rendition-rules.types';
import { KEYFRAME_END_MARGIN_SECONDS, KEYFRAME_INTERVAL_SECONDS, KEYFRAME_MAX_COUNT, MEDIA_VISION_TILE_OVERLAP_RATIO } from './constants';

export function keyframeTimesOf({ durationSeconds }: { durationSeconds: number }): number[] {
  const wantedCount = Math.ceil(durationSeconds / KEYFRAME_INTERVAL_SECONDS);
  const times =
    wantedCount <= KEYFRAME_MAX_COUNT
      ? Array.from({ length: wantedCount }, (_, index) => index * KEYFRAME_INTERVAL_SECONDS)
      : Array.from({ length: KEYFRAME_MAX_COUNT }, (_, index) => (index * durationSeconds) / KEYFRAME_MAX_COUNT);
  return times.filter((seconds, index) => index === 0 || seconds < durationSeconds - KEYFRAME_END_MARGIN_SECONDS);
}

export function gifFrameIndicesOf({ frameCount, maxFrames }: { frameCount: number; maxFrames: number }): number[] {
  if (frameCount <= maxFrames) return Array.from({ length: frameCount }, (_, index) => index);
  return Array.from({ length: maxFrames }, (_, index) => Math.floor((index * frameCount) / maxFrames));
}

export function tileBandsOf({ height, bandCount }: { height: number; bandCount: number }): BandBounds[] {
  const stride = height / bandCount;
  const halfOverlap = Math.round((stride * MEDIA_VISION_TILE_OVERLAP_RATIO) / 2);
  return Array.from({ length: bandCount }, (_, index) => ({
    top: Math.max(0, Math.round(index * stride) - halfOverlap),
    bottom: Math.min(height, Math.round((index + 1) * stride) + halfOverlap),
  }));
}

export enum TextPartStep {
  Append = 'append',
  Flush = 'flush',
  OverCeiling = 'over-ceiling',
}

export function repeatedFramePathsOf({ frames }: { frames: FrameDigest[] }): string[] {
  return frames.filter((frame, index) => frames.findIndex((other) => other.digest === frame.digest) !== index).map(({ path }) => path);
}

export function pdfBatchRangeOf({
  pageCount,
  firstPage,
  batchPages,
}: {
  pageCount: number;
  firstPage: number;
  batchPages: number;
}): PdfBatchRange {
  return { firstPage, lastPage: Math.min(pageCount, firstPage + batchPages - 1) };
}

export function pdfNextPageOf({
  firstPage,
  renderedCount,
  pageCount,
}: {
  firstPage: number;
  renderedCount: number;
  pageCount: number;
}): number | null {
  const nextPage = firstPage + renderedCount;
  return nextPage > pageCount ? null : nextPage;
}

export function isScannedPage({ pageText }: { pageText: string }): boolean {
  return pageText.trim().length === 0;
}

export function scannedBatchOf({
  scannedPageNumbers,
  fromPage,
  batchPages,
}: {
  scannedPageNumbers: number[];
  fromPage: number;
  batchPages: number;
}): ScannedBatch {
  const pending = scannedPageNumbers.filter((pageNumber) => pageNumber >= fromPage);
  const [pageAfterBatch] = pending.slice(batchPages);
  return { renderedPages: pending.slice(0, batchPages), nextPage: pageAfterBatch === undefined ? null : pageAfterBatch };
}

export function textPartStepOf({
  partBytes,
  pageBytes,
  ceilingBytes,
}: {
  partBytes: number;
  pageBytes: number;
  ceilingBytes: number;
}): TextPartStep {
  if (pageBytes > ceilingBytes) return TextPartStep.OverCeiling;
  if (partBytes + pageBytes > ceilingBytes) return TextPartStep.Flush;
  return TextPartStep.Append;
}
