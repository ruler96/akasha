import { type BandBounds } from '@akasha/core';
import { type ImageStep } from './types/constants.types';
import { type ArchiveEntry, type ArchiveLimits, type ArchiveReading } from './types/zip-archive.types';
import { type PreparedRendition } from './types/media-preparer.types';
import { type MediaProbe } from './media-probe-port';
import { type RenditionStep, type RenderedPage, type GifFrameFile, type JpegFile, type ImageSize } from './types/rendition-plan.types';

export type MediaToolbox = {
  probe: MediaProbe;
  run: (step: RenditionStep) => Promise<void>;
  speechChunks: () => Promise<PreparedRendition[]>;
  keyframes: () => Promise<PreparedRendition[]>;
  renderedPages: () => Promise<RenderedPage[]>;
  gifFrames: ({ count }: { count: number }) => Promise<GifFrameFile[]>;
  discard: ({ paths }: { paths: string[] }) => Promise<void>;
  pageTexts: () => AsyncIterable<string>;
  writeTextPart: ({ index, text }: { index: number; text: string }) => Promise<PreparedRendition>;
  scannedPage: ({ pageNumber }: { pageNumber: number }) => PreparedRendition;
  assertDeclared: () => Promise<void>;
  toJpeg: ({ step }: { step: ImageStep }) => Promise<JpegFile>;
  archive: ({ limits }: { limits: ArchiveLimits }) => Promise<ArchiveReading>;
  writeArchiveEntry: ({ entry, index, mime }: { entry: ArchiveEntry; index: number; mime: string }) => Promise<PreparedRendition>;
  imageSize: () => Promise<ImageSize>;
  cropBand: ({ band, width, index }: { band: BandBounds; width: number; index: number }) => Promise<PreparedRendition>;
  failureOf: ({ error }: { error: Error }) => Error;
};
