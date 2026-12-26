import type { BandBounds } from './types/media-rendition-rules.types';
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
