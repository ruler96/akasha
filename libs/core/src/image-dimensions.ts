import type { ImageDimensions } from './types/image-dimensions.types';
import { JPEG_SIGNATURE, MEDIA_IMAGE_TOO_SMALL_MESSAGE, MEDIA_VISION_MIN_DIMENSION_PIXELS, PNG_SIGNATURE } from './constants';

const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const PNG_HEADER_LENGTH = 24;
const JPEG_SEGMENT_START = 2;
const JPEG_SEGMENT_LENGTH_OFFSET = 2;
const JPEG_FRAME_HEIGHT_OFFSET = 5;
const JPEG_FRAME_WIDTH_OFFSET = 7;
const JPEG_FRAME_HEADER_LENGTH = 9;
const JPEG_FRAME_MARKERS = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf];
const JPEG_MARKER_PREFIX = 0xff;

function startsWithSignature({ bytes, signature }: { bytes: Uint8Array; signature: number[] }): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function pngDimensionsOf({ bytes }: { bytes: Uint8Array }): ImageDimensions | null {
  if (bytes.length < PNG_HEADER_LENGTH) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(PNG_WIDTH_OFFSET), height: view.getUint32(PNG_HEIGHT_OFFSET) };
}

function jpegFrameOffsetOf({ bytes }: { bytes: Uint8Array }): number | null {
  let offset = JPEG_SEGMENT_START;
  while (offset + JPEG_SEGMENT_LENGTH_OFFSET + 1 < bytes.length) {
    if (bytes[offset] !== JPEG_MARKER_PREFIX) return null;
    const marker = bytes[offset + 1];
    if (marker !== undefined && JPEG_FRAME_MARKERS.includes(marker)) return offset;
    const segmentLength = new DataView(bytes.buffer, bytes.byteOffset + offset + 2, 2).getUint16(0);
    offset += JPEG_SEGMENT_LENGTH_OFFSET + segmentLength;
  }
  return null;
}

function jpegDimensionsOf({ bytes }: { bytes: Uint8Array }): ImageDimensions | null {
  const frameOffset = jpegFrameOffsetOf({ bytes });
  if (frameOffset === null || frameOffset + JPEG_FRAME_HEADER_LENGTH > bytes.length) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint16(frameOffset + JPEG_FRAME_WIDTH_OFFSET),
    height: view.getUint16(frameOffset + JPEG_FRAME_HEIGHT_OFFSET),
  };
}

export function imageDimensionsOf({ bytes }: { bytes: Uint8Array }): ImageDimensions | null {
  if (startsWithSignature({ bytes, signature: PNG_SIGNATURE })) return pngDimensionsOf({ bytes });
  if (startsWithSignature({ bytes, signature: JPEG_SIGNATURE })) return jpegDimensionsOf({ bytes });
  return null;
}

export function imageTooSmallReasonOf({ dimensions }: { dimensions: ImageDimensions | null }): string | null {
  if (dimensions === null) return null;
  const isBelowVisionMinimum = Math.min(dimensions.width, dimensions.height) < MEDIA_VISION_MIN_DIMENSION_PIXELS;
  if (!isBelowVisionMinimum) return null;
  return `${MEDIA_IMAGE_TOO_SMALL_MESSAGE} (${dimensions.width}x${dimensions.height})`;
}
