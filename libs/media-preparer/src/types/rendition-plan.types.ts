import type { ProbeKind, RenditionStepKind } from '../constants';
import { type PreparationInput, type PreparedRendition } from './media-preparer.types';
import { type MediaToolbox } from '../media-toolbox-port';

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

export type GifPlan = { steps: RenditionStep[]; frameCount: number; frameTotal: number };

export type PdfPagesPlan = { step: RenditionStep; firstPage: number; lastPage: number; pageCount: number };

export type ScannedPlan = { steps: RenditionStep[]; nextPage: number | null };

export type ToolCommand<Tool extends string> = { tool: Tool; args: string[] };

export type RenderedPage = PreparedRendition & { pageNumber: number };

export type GifFrameFile = { path: string; digest: string };

export type JpegFile = { path: string; size: number };

export type ImageSize = { width: number; height: number };

export type ToolboxInput = Omit<PreparationInput, 'extractText' | 'fromPage'>;

export type MediaToolboxOf = ({ input }: { input: ToolboxInput }) => MediaToolbox;
