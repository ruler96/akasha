import { ExtractionOutcome, MediaKind, PDF_MIME, type ExtractionInput } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { MEDIA_UNSUPPORTED_KIND_MESSAGE } from '../src/constants';
import { type MediaAiPort } from '../src/media-ai-port';
import { extractorOf } from '../src/media-text-extractor';
import { TEST_OWNER_LANGUAGE } from './owners';

const VISION_PROMPT = 'Transcribe the image';
const HTML_TEXT = 'html text';
const MARKDOWN = '# Title\n## Metadata\nAuthor: x\n## Contents\n### Page 1\nBody one';
const TRANSCRIPT = 'spoken words';

type AiCall = { operation: string; input: unknown };

function recordingAiOf({ calls, vision }: { calls: AiCall[]; vision: string | null }): MediaAiPort {
  return {
    markdownOf: async (input) => {
      calls.push({ operation: 'markdown', input });
      return MARKDOWN;
    },
    visionTextOf: async (input) => {
      calls.push({ operation: 'vision', input });
      return vision;
    },
    transcriptOf: async (input) => {
      calls.push({ operation: 'transcript', input });
      return TRANSCRIPT;
    },
  };
}

function extractorWith({ calls, vision = null }: { calls: AiCall[]; vision?: string | null }) {
  return extractorOf({
    ai: recordingAiOf({ calls, vision }),
    htmlText: async () => HTML_TEXT,
    ownerLanguage: TEST_OWNER_LANGUAGE,
    visionPrompt: VISION_PROMPT,
  });
}

function inputOf({ kind, mime }: { kind: MediaKind; mime: string }): ExtractionInput {
  return { kind, mime, name: 'sha', bytes: new TextEncoder().encode('one\n\ntwo').buffer };
}

describe('the media text extractor', () => {
  it('normalizes plain text without calling the model', async () => {
    const calls: AiCall[] = [];
    const outcome = await extractorWith({ calls }).extract(inputOf({ kind: MediaKind.Text, mime: 'text/plain' }));
    expect(outcome.outcome).toBe(ExtractionOutcome.Text);
    expect(calls).toEqual([]);
  });

  it('reads html documents locally', async () => {
    const calls: AiCall[] = [];
    const outcome = await extractorWith({ calls }).extract(inputOf({ kind: MediaKind.Document, mime: 'text/html' }));
    expect(outcome).toEqual({ outcome: ExtractionOutcome.Text, text: HTML_TEXT });
    expect(calls).toEqual([]);
  });

  it('keeps only the body of a converted pdf and the whole markdown of any other document', async () => {
    const calls: AiCall[] = [];
    const pdf = await extractorWith({ calls }).extract(inputOf({ kind: MediaKind.Document, mime: PDF_MIME }));
    const other = await extractorWith({ calls }).extract(inputOf({ kind: MediaKind.Document, mime: 'application/msword' }));
    expect(pdf).toEqual({ outcome: ExtractionOutcome.Text, text: expect.stringContaining('Body one') });
    expect(pdf).not.toEqual({ outcome: ExtractionOutcome.Text, text: expect.stringContaining('Metadata') });
    expect(other).toEqual({ outcome: ExtractionOutcome.Text, text: MARKDOWN });
    expect(calls.map((call) => call.operation)).toEqual(['markdown', 'markdown']);
  });

  it('refuses an image that is not a recognized picture before calling the model', async () => {
    const calls: AiCall[] = [];
    await expect(extractorWith({ calls }).extract(inputOf({ kind: MediaKind.Image, mime: 'image/png' }))).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('sends the owner transcription language with the audio', async () => {
    const calls: AiCall[] = [];
    const outcome = await extractorWith({ calls }).extract(inputOf({ kind: MediaKind.Audio, mime: 'audio/mpeg' }));
    const language = (await TEST_OWNER_LANGUAGE.current()).transcription;
    expect(outcome).toEqual({ outcome: ExtractionOutcome.Text, text: TRANSCRIPT });
    expect(calls).toEqual([{ operation: 'transcript', input: { bytes: expect.any(ArrayBuffer), language } }]);
  });

  it('refuses a kind it has no reader for', () => {
    expect(() => extractorWith({ calls: [] }).extract(inputOf({ kind: MediaKind.Video, mime: 'video/mp4' }))).toThrow(
      MEDIA_UNSUPPORTED_KIND_MESSAGE,
    );
  });
});
