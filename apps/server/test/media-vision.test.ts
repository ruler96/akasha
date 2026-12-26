import { TEST_OWNER_LANGUAGE } from './owners';
import { describe, expect, it, vi } from 'vitest';
import {
  ExtractionOutcome,
  MediaKind,
  ownerLanguageOf,
  TranscriptionLanguage,
  TransientExtractionError,
  UnsupportedMediaError,
  VisionTruncatedError,
} from '@akasha/core';
import {
  MEDIA_AI_NOT_CONFIGURED_MESSAGE,
  MEDIA_MALFORMED_ANSWER_MESSAGE,
  MEDIA_PROVIDER_BUDGET_MILLISECONDS,
  MEDIA_VISION_MAX_COMPLETION_TOKENS,
  MEDIA_VISION_MODEL,
} from '../src/constants';
import { VisionFinishReason } from '../src/enums';
import { fakeAiExtractorOf } from './media-ai-extractor';
import { fakePause } from '@akasha/core/test-support';
import { MEDIA_VISION_PROMPT } from '@akasha/core';

type VisionRequest = {
  chat_template_kwargs?: { enable_thinking?: boolean };
  max_completion_tokens?: number;
  messages?: { role: string; content: { type: string; text?: string }[] }[];
};

type VisionAnswer = { content: string | null; finish_reason: string };

const TRUNCATED_BY_REASONING = {
  id: 'chatcmpl-truncated',
  object: 'chat.completion',
  choices: [
    {
      index: 0,
      message: { role: 'assistant', content: '', reasoning_content: 'Vou transcrever linha por linha...' },
      finish_reason: VisionFinishReason.Length,
    },
  ],
  usage: { prompt_tokens: 321, completion_tokens: 2048, total_tokens: 2369 },
};

function visionResponseOf({ answer }: { answer: VisionAnswer }): unknown {
  return {
    id: 'chatcmpl-probe',
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: answer.content }, finish_reason: answer.finish_reason }],
    usage: { prompt_tokens: 318, completion_tokens: 71, total_tokens: 389 },
  };
}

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

const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const ONE_PIXEL_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function bufferOf({ bytes }: { bytes: Uint8Array }): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function imageInputOf({ bytes }: { bytes: Uint8Array }): { bytes: ArrayBuffer; mime: string; kind: MediaKind; name: string } {
  return { bytes: bufferOf({ bytes }), mime: 'image/jpeg', kind: MediaKind.Image, name: 'sha' };
}

function imageInput(): { bytes: ArrayBuffer; mime: string; kind: MediaKind; name: string } {
  return imageInputOf({ bytes: new Uint8Array([...JPEG_HEADER, 0x00, 0x10]) });
}

describe('workers ai vision extraction', () => {
  it('sends the vision prompt as the text part of the user message', async () => {
    const { ai, requests } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Stop } }),
    });
    await fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
      imageInput(),
    );
    expect(requests.map(({ body }) => body.messages?.[0]?.content[0]?.text)).toEqual([MEDIA_VISION_PROMPT]);
  });

  it('refuses an image whose bytes are text, naming the sniffed kind, without asking the model', async () => {
    const { ai, requests } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Stop } }),
    });
    const text = new TextEncoder().encode('plain words, not a picture');
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInputOf({ bytes: text }),
      ),
    ).rejects.toThrow('unrecognized content: text');
    expect(requests).toEqual([]);
  });

  it('refuses an image whose bytes are binary and match no image format, naming the sniffed kind', async () => {
    const { ai, requests } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Stop } }),
    });
    const binary = new Uint8Array([0x00, 0xfe, 0xc3, 0x28, 0x81, 0x00]);
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInputOf({ bytes: binary }),
      ),
    ).rejects.toThrow('unrecognized content: binary');
    expect(requests).toEqual([]);
  });

  it('refuses an image below the vision model minimum as unsupported, without asking the model', async () => {
    const { ai, requests } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Stop } }),
    });
    const onePixelPng = Uint8Array.from(atob(ONE_PIXEL_PNG_BASE64), (character) => character.charCodeAt(0));
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract({
        ...imageInputOf({ bytes: onePixelPng }),
        mime: 'image/png',
      }),
    ).rejects.toThrow(UnsupportedMediaError);
    expect(requests).toEqual([]);
  });

  it('asks the vision model for the transcription with thinking disabled and a completion budget', async () => {
    const { ai, requests } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Stop } }),
    });
    await fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
      imageInput(),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      model: MEDIA_VISION_MODEL,
      body: { chat_template_kwargs: { enable_thinking: false }, max_completion_tokens: MEDIA_VISION_MAX_COMPLETION_TOKENS },
    });
    expect(requests[0]?.body).not.toHaveProperty('max_tokens');
  });

  it('returns the transcribed text when the model stops on its own', async () => {
    const { ai } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Stop } }),
    });
    expect(
      await fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).toEqual({
      outcome: ExtractionOutcome.Text,
      text: 'Item 1',
    });
  });

  it('reports no text when the model stops with an empty answer', async () => {
    const { ai } = visionAiReturning({
      response: visionResponseOf({ answer: { content: '', finish_reason: VisionFinishReason.Stop } }),
    });
    expect(
      await fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).toEqual({
      outcome: ExtractionOutcome.NoText,
    });
  });

  it('reports no text when the model stops with a null answer', async () => {
    const { ai } = visionAiReturning({
      response: visionResponseOf({ answer: { content: null, finish_reason: VisionFinishReason.Stop } }),
    });
    expect(
      await fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).toEqual({
      outcome: ExtractionOutcome.NoText,
    });
  });

  it('reports a cut answer as truncated when reasoning used the whole budget and the answer is empty', async () => {
    const { ai } = visionAiReturning({ response: TRUNCATED_BY_REASONING });
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).rejects.toBeInstanceOf(VisionTruncatedError);
  });

  it('reports a cut answer as truncated when the answer is cut at the limit with a null content', async () => {
    const { ai } = visionAiReturning({
      response: visionResponseOf({ answer: { content: null, finish_reason: VisionFinishReason.Length } }),
    });
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).rejects.toBeInstanceOf(VisionTruncatedError);
  });

  it('reports a cut answer as truncated even with text, so no partial transcript is kept', async () => {
    const { ai } = visionAiReturning({
      response: visionResponseOf({ answer: { content: 'Item 1', finish_reason: VisionFinishReason.Length } }),
    });
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).rejects.toBeInstanceOf(VisionTruncatedError);
  });
});

describe('workers ai provider calls are bounded', () => {
  function hangingAi(): Ai {
    const neverAnswers = () => new Promise<unknown>(() => undefined);
    return { run: neverAnswers, toMarkdown: neverAnswers } as unknown as Ai;
  }

  async function abandonedAt({ work }: { work: Promise<unknown> }): Promise<string> {
    const outcome = work.then(
      () => 'answered',
      () => 'abandoned',
    );
    await vi.advanceTimersByTimeAsync(MEDIA_PROVIDER_BUDGET_MILLISECONDS);
    return outcome;
  }

  it('abandons a vision call that never answers once its budget is spent', async () => {
    vi.useFakeTimers();
    expect(
      await abandonedAt({
        work: fakeAiExtractorOf({
          ai: hangingAi(),
          pause: fakePause,
          ownerLanguage: TEST_OWNER_LANGUAGE,
          visionPrompt: MEDIA_VISION_PROMPT,
        }).extract(imageInput()),
      }),
    ).toBe('abandoned');
    vi.useRealTimers();
  });

  it('classifies a vision call abandoned at its budget as transient, so the job retries', async () => {
    vi.useFakeTimers();
    const outcome = fakeAiExtractorOf({
      ai: hangingAi(),
      pause: fakePause,
      ownerLanguage: TEST_OWNER_LANGUAGE,
      visionPrompt: MEDIA_VISION_PROMPT,
    }).extract(imageInput());
    const rejection = outcome.then(
      () => undefined,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(MEDIA_PROVIDER_BUDGET_MILLISECONDS);
    expect(await rejection).toBeInstanceOf(TransientExtractionError);
    vi.useRealTimers();
  });

  it('abandons a transcription that never answers once its budget is spent', async () => {
    vi.useFakeTimers();
    const audio = { bytes: bufferOf({ bytes: new Uint8Array([1, 2, 3]) }), mime: 'audio/mpeg', kind: MediaKind.Audio, name: 'sha' };
    expect(
      await abandonedAt({
        work: fakeAiExtractorOf({
          ai: hangingAi(),
          pause: fakePause,
          ownerLanguage: TEST_OWNER_LANGUAGE,
          visionPrompt: MEDIA_VISION_PROMPT,
        }).extract(audio),
      }),
    ).toBe('abandoned');
    vi.useRealTimers();
  });

  it('abandons a document conversion that never answers once its budget is spent', async () => {
    vi.useFakeTimers();
    const pdf = {
      bytes: bufferOf({ bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }),
      mime: 'application/pdf',
      kind: MediaKind.Document,
      name: 'sha',
    };
    expect(
      await abandonedAt({
        work: fakeAiExtractorOf({
          ai: hangingAi(),
          pause: fakePause,
          ownerLanguage: TEST_OWNER_LANGUAGE,
          visionPrompt: MEDIA_VISION_PROMPT,
        }).extract(pdf),
      }),
    ).toBe('abandoned');
    vi.useRealTimers();
  });
});

describe('workers ai answers are total', () => {
  it('names the missing AI binding instead of failing on an undefined call', async () => {
    await expect(
      fakeAiExtractorOf({
        ai: undefined,
        pause: fakePause,
        ownerLanguage: TEST_OWNER_LANGUAGE,
        visionPrompt: MEDIA_VISION_PROMPT,
      }).extract(imageInput()),
    ).rejects.toThrow(MEDIA_AI_NOT_CONFIGURED_MESSAGE);
  });

  it('transcribes in the language of the owner locale', async () => {
    const requests: { language?: string }[] = [];
    const ai = {
      run: async (_model: string, body: { language?: string }) => {
        requests.push(body);
        return { text: 'texto' };
      },
    } as unknown as Ai;
    const audio = { bytes: bufferOf({ bytes: new Uint8Array([1, 2, 3]) }), mime: 'audio/mpeg', kind: MediaKind.Audio, name: 'sha' };
    await fakeAiExtractorOf({
      ai,
      pause: fakePause,
      ownerLanguage: { current: async () => ownerLanguageOf({ locale: 'pt-BR' }) },
      visionPrompt: MEDIA_VISION_PROMPT,
    }).extract(audio);
    await fakeAiExtractorOf({
      ai,
      pause: fakePause,
      ownerLanguage: { current: async () => ownerLanguageOf({ locale: 'en-US' }) },
      visionPrompt: MEDIA_VISION_PROMPT,
    }).extract(audio);
    expect(requests.map((body) => body.language)).toEqual([TranscriptionLanguage.Portuguese, TranscriptionLanguage.English]);
  });

  it('treats a transcription without text as a malformed answer', async () => {
    const ai = { run: async () => ({}) } as unknown as Ai;
    const audio = { bytes: bufferOf({ bytes: new Uint8Array([1, 2, 3]) }), mime: 'audio/mpeg', kind: MediaKind.Audio, name: 'sha' };
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(audio),
    ).rejects.toThrow(MEDIA_MALFORMED_ANSWER_MESSAGE);
  });

  it('treats a vision choice without a message as a malformed answer', async () => {
    const ai = { run: async () => ({ choices: [{ finish_reason: 'stop' }] }) } as unknown as Ai;
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).rejects.toThrow(MEDIA_MALFORMED_ANSWER_MESSAGE);
  });

  it('treats a vision answer whose content is not text as a malformed answer', async () => {
    const ai = { run: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 42 } }] }) } as unknown as Ai;
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(
        imageInput(),
      ),
    ).rejects.toThrow(MEDIA_MALFORMED_ANSWER_MESSAGE);
  });

  it('treats a document conversion that is not a list of results as a malformed answer', async () => {
    const ai = { toMarkdown: async () => 'not a list' } as unknown as Ai;
    const pdf = {
      bytes: bufferOf({ bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }),
      mime: 'application/pdf',
      kind: MediaKind.Document,
      name: 'sha',
    };
    await expect(
      fakeAiExtractorOf({ ai, pause: fakePause, ownerLanguage: TEST_OWNER_LANGUAGE, visionPrompt: MEDIA_VISION_PROMPT }).extract(pdf),
    ).rejects.toThrow(MEDIA_MALFORMED_ANSWER_MESSAGE);
  });
});
