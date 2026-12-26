import { MEDIA_VISION_PROMPT, MediaKind } from '@akasha/core';
import { fakePause } from '@akasha/core/test-support';
import { describe, expect, it } from 'vitest';
import { TEST_OWNER_LANGUAGE } from '../owners';
import { MEDIA_VISION_MODEL } from '../../src/adapters/extractor-adapter';
import { fakeAiExtractorOf } from '../media-ai-extractor';
import { SOURCE_EMBEDDING_MODEL } from '../../src/adapters/embedder-adapter';

describe('the Workers AI model identifiers', () => {
  it('pins the vision model the extractor asks for', () => {
    expect(MEDIA_VISION_MODEL).toBe('@cf/google/gemma-4-26b-a4b-it');
  });

  it('pins the embedding model the embedder asks for', () => {
    expect(SOURCE_EMBEDDING_MODEL).toBe('@cf/baai/bge-m3');
  });

  it('sends the vision request to exactly the vision model', async () => {
    const models: string[] = [];
    const ai = {
      run: async (model: string) => {
        models.push(model);
        return { choices: [{ finish_reason: 'stop', message: { content: 'Item 1' } }] };
      },
    } as unknown as Ai;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    await fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract({
      bytes: jpeg.buffer,
      mime: 'image/jpeg',
      kind: MediaKind.Image,
      name: 'sha',
    });
    expect(models).toEqual([MEDIA_VISION_MODEL]);
  });
});
