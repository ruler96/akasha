import {
  gifFrameIndicesOf,
  keyframeTimesOf,
  pdfBatchRangeOf,
  scannedBatchOf,
  isScannedPage,
  TextPartStep,
  textPartStepOf,
  MediaMime,
  PreparationKind,
  repeatedFramePathsOf,
  pdfNextPageOf,
} from '@akasha/core';
import {
  GIF_FRAMES_READ_NOTE_SUFFIX,
  GIF_MAX_FRAMES,
  NO_PAGES_RENDERED_REASON,
  PDF_TEXT_PART_NAME_PREFIX,
  RenditionStepKind,
  ProbeKind,
  RefusalKind,
  NO_AUDIO_OR_VIDEO_STREAM_REASON,
  NO_AUDIO_STREAM_REASON,
  PDF_BATCH_PAGES,
  PDF_FIRST_PAGE,
} from './constants';
import type { GifPlan, PdfPagesPlan, RenditionStep, ScannedPlan } from './types/rendition-plan.types';
import type { MediaProbe } from './media-probe-port';
import type { MediaToolbox } from './media-toolbox-port';
import type { PreparationInput, PreparedMedia, PreparedRendition } from './types/media-preparer.types';

export class RenditionRefusedError extends Error {
  readonly kind: RefusalKind;

  constructor({ kind, reason }: { kind: RefusalKind; reason: string }) {
    super(reason);
    this.kind = kind;
  }
}

const SPEECH_STEP: RenditionStep = { kind: RenditionStepKind.SpeechChunks };

export async function videoPlanOf({ probe }: { probe: MediaProbe }): Promise<RenditionStep[]> {
  const speechSteps = (await probe({ kind: ProbeKind.Audio })) ? [SPEECH_STEP] : [];
  const frameSteps = (await probe({ kind: ProbeKind.Video })) ? await keyframeStepsOf({ probe }) : [];
  if (speechSteps.length + frameSteps.length === 0) {
    throw new RenditionRefusedError({ kind: RefusalKind.NoAudioOrVideo, reason: NO_AUDIO_OR_VIDEO_STREAM_REASON });
  }
  return [...speechSteps, ...frameSteps];
}

async function keyframeStepsOf({ probe }: { probe: MediaProbe }): Promise<RenditionStep[]> {
  const times = keyframeTimesOf({ durationSeconds: await probe({ kind: ProbeKind.DurationSeconds }) });
  return times.map((seconds, index) => ({ kind: RenditionStepKind.Keyframe, seconds, index }));
}

export async function speechSourcePlanOf({ probe }: { probe: MediaProbe }): Promise<RenditionStep[]> {
  if (!(await probe({ kind: ProbeKind.Audio })))
    throw new RenditionRefusedError({ kind: RefusalKind.NoAudio, reason: NO_AUDIO_STREAM_REASON });
  return [SPEECH_STEP];
}

export async function gifPlanOf({ probe }: { probe: MediaProbe }): Promise<GifPlan> {
  const frameTotal = await probe({ kind: ProbeKind.GifFrameCount });
  const indices = gifFrameIndicesOf({ frameCount: frameTotal, maxFrames: GIF_MAX_FRAMES });
  return { steps: [{ kind: RenditionStepKind.GifFrames, indices }], frameCount: indices.length, frameTotal };
}

export async function pdfPagesPlanOf({ probe, fromPage }: { probe: MediaProbe; fromPage: number }): Promise<PdfPagesPlan> {
  const pageCount = await probe({ kind: ProbeKind.PdfPageCount });
  const { firstPage, lastPage } = pdfBatchRangeOf({ pageCount, firstPage: fromPage, batchPages: PDF_BATCH_PAGES });
  return { step: { kind: RenditionStepKind.PdfPages, firstPage, lastPage }, firstPage, lastPage, pageCount };
}

export function pdfTextStepOf(): RenditionStep {
  return { kind: RenditionStepKind.PdfText };
}

export async function scannedPageNumbersOf({ pageTexts }: { pageTexts: AsyncIterable<string> }): Promise<number[]> {
  const pageNumbers: number[] = [];
  let pageNumber = PDF_FIRST_PAGE;
  for await (const pageText of pageTexts) {
    if (isScannedPage({ pageText })) pageNumbers.push(pageNumber);
    pageNumber += 1;
  }
  return pageNumbers;
}

export function scannedPlanOf({ scannedPageNumbers, fromPage }: { scannedPageNumbers: number[]; fromPage: number }): ScannedPlan {
  const { renderedPages, nextPage } = scannedBatchOf({ scannedPageNumbers, fromPage, batchPages: PDF_BATCH_PAGES });
  return { steps: renderedPages.map((pageNumber) => ({ kind: RenditionStepKind.ScannedPage, pageNumber })), nextPage };
}

export async function textPartsOf({
  pageTexts,
  ceilingBytes,
}: {
  pageTexts: AsyncIterable<string>;
  ceilingBytes: number;
}): Promise<string[]> {
  const parts: string[] = [];
  let part = '';
  let partBytes = 0;
  for await (const pageText of pageTexts) {
    const pageBytes = Buffer.byteLength(pageText);
    const step = textPartStepOf({ partBytes, pageBytes, ceilingBytes });
    if (step === TextPartStep.OverCeiling) {
      throw new RenditionRefusedError({ kind: RefusalKind.TextOverCeiling, reason: `text layer is over ${ceilingBytes} bytes` });
    }
    if (step === TextPartStep.Flush) {
      parts.push(part);
      part = '';
      partBytes = 0;
    }
    part += pageText;
    partBytes += pageBytes;
  }
  return [...parts, part];
}

async function runInOrderOf({ toolbox, steps }: { toolbox: MediaToolbox; steps: RenditionStep[] }): Promise<void> {
  await steps.reduce<Promise<void>>(async (previous, step) => {
    await previous;
    await toolbox.run(step);
  }, Promise.resolve());
}

async function runTolerantlyOf({
  toolbox,
  steps,
  signal,
}: {
  toolbox: MediaToolbox;
  steps: RenditionStep[];
  signal?: AbortSignal;
}): Promise<Error[]> {
  return steps.reduce<Promise<Error[]>>(async (previous, step) => {
    const failuresSoFar = await previous;
    signal?.throwIfAborted();
    const failure = await toolbox.run(step).then(
      () => null,
      (error: Error) => error,
    );
    return failure === null ? failuresSoFar : [...failuresSoFar, failure];
  }, Promise.resolve([]));
}

async function videoMediaOf({ toolbox, input }: { toolbox: MediaToolbox; input: PreparationInput }): Promise<PreparedMedia> {
  const steps = await videoPlanOf({ probe: toolbox.probe });
  const speechSteps = steps.filter(({ kind }) => kind === RenditionStepKind.SpeechChunks);
  const frameSteps = steps.filter(({ kind }) => kind === RenditionStepKind.Keyframe);
  await runInOrderOf({ toolbox, steps: speechSteps });
  const speech = speechSteps.length === 0 ? [] : await toolbox.speechChunks();
  const failures = await runTolerantlyOf({ toolbox, steps: frameSteps, signal: input.signal });
  const frames = frameSteps.length === 0 ? [] : await toolbox.keyframes();
  if (frameSteps.length > 0 && frames.length === 0) throw failures[0];
  if (speech.length + frames.length === 0) {
    throw new RenditionRefusedError({ kind: RefusalKind.NoAudioOrVideo, reason: NO_AUDIO_OR_VIDEO_STREAM_REASON });
  }
  return { renditions: [...speech, ...frames], note: null, pageBatch: null };
}

async function speechSourceMediaOf({ toolbox, input }: { toolbox: MediaToolbox; input: PreparationInput }): Promise<PreparedMedia> {
  await runInOrderOf({ toolbox, steps: await speechSourcePlanOf({ probe: toolbox.probe }) });
  return { renditions: await toolbox.speechChunks(), note: null, pageBatch: null };
}

async function gifMediaOf({ toolbox, input }: { toolbox: MediaToolbox; input: PreparationInput }): Promise<PreparedMedia> {
  const { steps, frameCount, frameTotal } = await gifPlanOf({ probe: toolbox.probe });
  input.signal?.throwIfAborted();
  await runInOrderOf({ toolbox, steps });
  const frames = await toolbox.gifFrames({ count: frameCount });
  const repeated = repeatedFramePathsOf({ frames });
  await toolbox.discard({ paths: repeated });
  const renditions = frames.filter(({ path }) => !repeated.includes(path)).map(({ path }) => ({ path, mime: MediaMime.Jpeg }));
  const note = frameCount < frameTotal ? `${frameCount} of ${frameTotal} ${GIF_FRAMES_READ_NOTE_SUFFIX}` : null;
  return { renditions, note, pageBatch: null };
}

async function pdfPagesMediaOf({ toolbox, input }: { toolbox: MediaToolbox; input: PreparationInput }): Promise<PreparedMedia> {
  const { step, firstPage, lastPage, pageCount } = await pdfPagesPlanOf({ probe: toolbox.probe, fromPage: input.fromPage });
  const renderFailure = await toolbox.run(step).then(
    () => null,
    (error: unknown) => error,
  );
  const batchPages = (await toolbox.renderedPages()).filter(({ pageNumber }) => pageNumber >= firstPage && pageNumber <= lastPage);
  const pages = renderFailure === null ? batchPages : batchPages.slice(0, -1);
  if (pages.length === 0 && renderFailure !== null) throw renderFailure;
  if (pages.length === 0) throw new RenditionRefusedError({ kind: RefusalKind.NoPagesRendered, reason: NO_PAGES_RENDERED_REASON });
  return {
    renditions: pages.map(({ path, mime }) => ({ path, mime })),
    note: null,
    pageBatch: { nextPage: pdfNextPageOf({ firstPage, renderedCount: pages.length, pageCount }), pageTotal: pageCount },
  };
}

async function pdfTextMediaOf({
  toolbox,
  input,
  ceilingBytes,
}: {
  toolbox: MediaToolbox;
  input: PreparationInput;
  ceilingBytes: number;
}): Promise<PreparedMedia> {
  await toolbox.run(pdfTextStepOf());
  const scannedPageNumbers = await scannedPageNumbersOf({ pageTexts: toolbox.pageTexts() });
  const textRenditions: PreparedRendition[] =
    input.fromPage === PDF_FIRST_PAGE
      ? await Promise.all(
          (await textPartsOf({ pageTexts: toolbox.pageTexts(), ceilingBytes }))
            .filter((text) => text.trim().length > 0)
            .map((text, index) => toolbox.writeTextPart({ index: index + 1, text })),
        )
      : [];
  const { steps, nextPage } = scannedPlanOf({ scannedPageNumbers, fromPage: input.fromPage });
  await runInOrderOf({ toolbox, steps });
  const scannedRenditions = steps.flatMap((step) =>
    step.kind === RenditionStepKind.ScannedPage ? [toolbox.scannedPage({ pageNumber: step.pageNumber })] : [],
  );
  const renditions = [...textRenditions, ...scannedRenditions];
  if (renditions.length === 0) throw new RenditionRefusedError({ kind: RefusalKind.NoTextPagesRendered, reason: NO_PAGES_RENDERED_REASON });
  return { renditions, note: null, pageBatch: { nextPage, pageTotal: scannedPageNumbers.length } };
}

export function mediaRenditionsOf({
  kind,
  toolbox,
  input,
  ceilingBytes,
}: {
  kind: PreparationKind;
  toolbox: MediaToolbox;
  input: PreparationInput;
  ceilingBytes: number;
}): Promise<PreparedMedia> {
  if (kind === PreparationKind.Video) return videoMediaOf({ toolbox, input });
  if (kind === PreparationKind.Gif) return gifMediaOf({ toolbox, input });
  if (kind === PreparationKind.SpeechSource) return speechSourceMediaOf({ toolbox, input });
  if (!input.extractText) return pdfPagesMediaOf({ toolbox, input });
  return pdfTextMediaOf({ toolbox, input, ceilingBytes });
}
