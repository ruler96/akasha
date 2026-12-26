import { describe, expect, it } from 'vitest';
import { PDF_BATCH_PAGES, ProbeKind, RefusalKind, RenditionStepKind } from './constants';
import {
  gifPlanOf,
  pdfPagesPlanOf,
  scannedPageNumbersOf,
  scannedPlanOf,
  speechSourcePlanOf,
  textPartsOf,
  videoPlanOf,
} from './rendition-plan';
import type { ProbeAnswers } from './types/rendition-plan.types';
import type { MediaProbe } from './media-probe-port';

const LABEL = 'clip.mp4';
const DURATION_SECONDS = 60;
const GIF_FRAME_TOTAL = 40;
const PAGE_COUNT = 250;

type ProbeFixture = { [Kind in ProbeKind]: () => Promise<ProbeAnswers[Kind]> };

function probeOf({ overrides }: { overrides: Partial<ProbeFixture> }): MediaProbe {
  const answers: ProbeFixture = {
    [ProbeKind.Audio]: async () => false,
    [ProbeKind.Video]: async () => false,
    [ProbeKind.DurationSeconds]: async () => DURATION_SECONDS,
    [ProbeKind.GifFrameCount]: async () => GIF_FRAME_TOTAL,
    [ProbeKind.PdfPageCount]: async () => PAGE_COUNT,
    ...overrides,
  };
  return ({ kind }) => answers[kind]();
}

async function* pagesOf({ texts }: { texts: string[] }): AsyncGenerator<string> {
  yield* texts;
}

describe('rendition plan', () => {
  it('plans speech then keyframes for a video with both streams', async () => {
    const steps = await videoPlanOf({
      probe: probeOf({ overrides: { [ProbeKind.Audio]: async () => true, [ProbeKind.Video]: async () => true } }),
    });
    expect(steps[0]).toEqual({ kind: RenditionStepKind.SpeechChunks });
    expect(steps.slice(1).every(({ kind }) => kind === RenditionStepKind.Keyframe)).toBe(true);
    expect(steps.length).toBeGreaterThan(1);
  });

  it('plans only speech when there is no video stream and never probes the duration', async () => {
    let durationProbed = false;
    const probe = probeOf({
      overrides: {
        [ProbeKind.Audio]: async () => true,
        [ProbeKind.DurationSeconds]: async () => {
          durationProbed = true;
          return DURATION_SECONDS;
        },
      },
    });
    expect(await videoPlanOf({ probe })).toEqual([{ kind: RenditionStepKind.SpeechChunks }]);
    expect(durationProbed).toBe(false);
  });

  it('refuses a video with neither stream', async () => {
    await expect(videoPlanOf({ probe: probeOf({ overrides: {} }) })).rejects.toMatchObject({ kind: RefusalKind.NoAudioOrVideo });
  });

  it('refuses a speech source without audio and plans speech with it', async () => {
    await expect(speechSourcePlanOf({ probe: probeOf({ overrides: {} }) })).rejects.toMatchObject({ kind: RefusalKind.NoAudio });
    expect(await speechSourcePlanOf({ probe: probeOf({ overrides: { [ProbeKind.Audio]: async () => true } }) })).toEqual([
      { kind: RenditionStepKind.SpeechChunks },
    ]);
  });

  it('samples a long gif down to a capped frame count', async () => {
    const { steps, frameCount, frameTotal } = await gifPlanOf({ probe: probeOf({ overrides: {} }) });
    expect(frameTotal).toBe(GIF_FRAME_TOTAL);
    expect(frameCount).toBeLessThan(GIF_FRAME_TOTAL);
    expect(steps).toHaveLength(1);
  });

  it('plans one batch of pdf pages from the requested page', async () => {
    const plan = await pdfPagesPlanOf({ probe: probeOf({ overrides: {} }), fromPage: 101 });
    expect(plan.pageCount).toBe(PAGE_COUNT);
    expect(plan.firstPage).toBe(101);
    expect(plan.lastPage).toBe(100 + PDF_BATCH_PAGES);
    expect(plan.step).toEqual({ kind: RenditionStepKind.PdfPages, firstPage: 101, lastPage: plan.lastPage });
  });

  it('finds scanned pages and plans them in batches', async () => {
    const scanned = await scannedPageNumbersOf({
      pageTexts: pagesOf({ texts: ['plenty of readable text on this page', '', 'more readable text again here'] }),
    });
    expect(scanned).toEqual([2]);
    const { steps, nextPage } = scannedPlanOf({ scannedPageNumbers: scanned, fromPage: 1 });
    expect(steps).toEqual([{ kind: RenditionStepKind.ScannedPage, pageNumber: 2 }]);
    expect(nextPage).toBeNull();
  });

  it('groups page texts under the ceiling and refuses a single page over it', async () => {
    const parts = await textPartsOf({ pageTexts: pagesOf({ texts: ['aaaa', 'bbbb', 'cccc'] }), ceilingBytes: 8 });
    expect(parts).toEqual(['aaaabbbb', 'cccc']);
    await expect(textPartsOf({ pageTexts: pagesOf({ texts: ['aaaaaaaaaa'] }), ceilingBytes: 8 })).rejects.toMatchObject({
      kind: RefusalKind.TextOverCeiling,
    });
  });
});
