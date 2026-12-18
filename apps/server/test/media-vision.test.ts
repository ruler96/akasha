import { describe, expect, it } from 'vitest';
import { ExtractionOutcome, MediaKind } from '@akasha/core';
import { MEDIA_VISION_MAX_TOKENS, MEDIA_VISION_MODEL } from '../src/constants';
import { workersAiExtractor } from '../src/media-extractors';

type VisionRequest = { chat_template_kwargs?: { enable_thinking?: boolean }; max_tokens?: number };

function visionAiReturning({ response }: { response: unknown }): { ai: Ai; requests: { model: string; body: VisionRequest }[] } {
  const requests: { model: string; body: VisionRequest }[] = [];
  const ai = {
    run: async (model: string, body: VisionRequest) => {
      requests.push({ model, body });
      return response;
    },
  } as unknown as Ai;
  return { ai, requests };
}

function imageInput(): { bytes: ArrayBuffer; mime: string; kind: MediaKind; name: string } {
  return { bytes: new TextEncoder().encode('image bytes').buffer, mime: 'image/jpeg', kind: MediaKind.Image, name: 'sha' };
}

describe('workers ai vision extraction', () => {
  it('asks the vision model for the transcription with thinking disabled', async () => {
    const { ai, requests } = visionAiReturning({
      response: { choices: [{ message: { content: 'Item 1' } }] },
    });
    await workersAiExtractor({ ai }).extract(imageInput());
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      model: MEDIA_VISION_MODEL,
      body: { chat_template_kwargs: { enable_thinking: false }, max_tokens: MEDIA_VISION_MAX_TOKENS },
    });
  });

  it('returns the transcribed text when the model answers', async () => {
    const { ai } = visionAiReturning({ response: { choices: [{ message: { content: 'Item 1' } }] } });
    expect(await workersAiExtractor({ ai }).extract(imageInput())).toEqual({ outcome: ExtractionOutcome.Text, text: 'Item 1' });
  });
});
