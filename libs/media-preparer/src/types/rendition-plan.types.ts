import type { PreparationKind } from '@akasha/core';
import type { RenditionStepKind } from '../constants';
import type { MediaTool } from '../media-tool-names';
import type { PreparationInput, PreparedMedia, PreparedRendition } from './media-preparer.types';

export type RenditionStep =
  | { kind: RenditionStepKind.SpeechChunks }
  | { kind: RenditionStepKind.Keyframe; seconds: number; index: number }
  | { kind: RenditionStepKind.GifFrames; indices: number[] }
  | { kind: RenditionStepKind.PdfPages; firstPage: number; lastPage: number }
  | { kind: RenditionStepKind.PdfText }
  | { kind: RenditionStepKind.ScannedPage; pageNumber: number };

export type MediaProbe = {
  hasAudio: () => Promise<boolean>;
  hasVideo: () => Promise<boolean>;
  durationSeconds: () => Promise<number>;
  gifFrameCount: () => Promise<number>;
  pdfPageCount: () => Promise<number>;
};

export type GifPlan = { steps: RenditionStep[]; frameCount: number; frameTotal: number };

export type PdfPagesPlan = { step: RenditionStep; firstPage: number; lastPage: number; pageCount: number };

export type ScannedPlan = { steps: RenditionStep[]; nextPage: number | null };

export type ToolCommand = { tool: MediaTool; args: string[] };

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
};

export type MediaRenditions = ({
  kind,
  toolbox,
  input,
  ceilingBytes,
}: {
  kind: PreparationKind;
  toolbox: MediaToolbox;
  input: PreparationInput;
  ceilingBytes: number;
}) => Promise<PreparedMedia>;

export type OutputsReader = ({
  directory,
  prefix,
  mime,
}: {
  directory: string;
  prefix: string;
  mime: string;
}) => Promise<PreparedRendition[]>;
