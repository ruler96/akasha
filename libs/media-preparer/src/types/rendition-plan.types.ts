import type { BandBounds } from '@akasha/core';
import type { ImageStep } from './constants.types';
import type { ArchiveEntry, ArchiveLimits, ArchiveReading } from './zip-archive.types';
import type { ProbeKind, RenditionStepKind } from '../constants';
import type { PreparationInput, PreparedRendition } from './media-preparer.types';

export type RenditionStep =
  | { kind: RenditionStepKind.SpeechChunks }
  | { kind: RenditionStepKind.Keyframe; seconds: number; index: number }
  | { kind: RenditionStepKind.GifFrames; indices: number[] }
  | { kind: RenditionStepKind.PdfPages; firstPage: number; lastPage: number }
  | { kind: RenditionStepKind.PdfText }
  | { kind: RenditionStepKind.ScannedPage; pageNumber: number };

export type ProbeAnswers = {
  [ProbeKind.Audio]: boolean;
  [ProbeKind.Video]: boolean;
  [ProbeKind.DurationSeconds]: number;
  [ProbeKind.GifFrameCount]: number;
  [ProbeKind.PdfPageCount]: number;
};

export type MediaProbe = <Kind extends ProbeKind>({ kind }: { kind: Kind }) => Promise<ProbeAnswers[Kind]>;

export type GifPlan = { steps: RenditionStep[]; frameCount: number; frameTotal: number };

export type PdfPagesPlan = { step: RenditionStep; firstPage: number; lastPage: number; pageCount: number };

export type ScannedPlan = { steps: RenditionStep[]; nextPage: number | null };

export type ToolCommand<Tool extends string> = { tool: Tool; args: string[] };

export type RenderedPage = PreparedRendition & { pageNumber: number };

export type GifFrameFile = { path: string; digest: string };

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

export type JpegFile = { path: string; size: number };

export type ImageSize = { width: number; height: number };

export type ToolboxInput = Omit<PreparationInput, 'extractText' | 'fromPage'>;

export type MediaToolboxOf = ({ input }: { input: ToolboxInput }) => MediaToolbox;
