import {
  ExtractionOutcome,
  MediaKind,
  QuotaExhaustedError,
  TransientExtractionError,
  type ExtractedText,
  type ExtractionInput,
  type MediaTextExtractor,
} from '@akasha/core';
import {
  MEDIA_BASE64_CHUNK_BYTES,
  MEDIA_CONVERSION_FAILED_MESSAGE,
  MEDIA_QUOTA_EXHAUSTED_PATTERN,
  MEDIA_DATA_URL_PREFIX,
  MEDIA_HTML_MIMES,
  MEDIA_TRANSCRIPTION_LANGUAGE,
  MEDIA_TRANSCRIPTION_MODEL,
  MEDIA_TRANSIENT_ERROR_PATTERN,
  MEDIA_UNSUPPORTED_KIND_MESSAGE,
  MEDIA_VISION_MAX_TOKENS,
  MEDIA_VISION_MODEL,
  MEDIA_VISION_PROMPT,
} from './constants';
import { htmlTextOf } from './html-text';

type WorkersAiTranscript = { text: string };

type WorkersAiVision = { choices: { message: { content: string | null } }[] };

type WorkersAiMarkdown = { format: string; data?: string }[];

export function classifyAiError({ error }: { error: unknown }): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (MEDIA_QUOTA_EXHAUSTED_PATTERN.test(message)) return new QuotaExhaustedError(message);
  if (MEDIA_TRANSIENT_ERROR_PATTERN.test(message)) return new TransientExtractionError(message);
  return error instanceof Error ? error : new Error(message);
}

export function base64Of({ bytes }: { bytes: ArrayBuffer }): string {
  const view = new Uint8Array(bytes);
  const chunkCount = Math.ceil(view.length / MEDIA_BASE64_CHUNK_BYTES);
  const chunks = Array.from({ length: chunkCount }, (_, index) =>
    String.fromCharCode(...view.subarray(index * MEDIA_BASE64_CHUNK_BYTES, (index + 1) * MEDIA_BASE64_CHUNK_BYTES)),
  );
  return btoa(chunks.join(''));
}

function textOutcome({ text }: { text: string }): ExtractedText {
  if (text.trim().length === 0) return { outcome: ExtractionOutcome.NoText };
  return { outcome: ExtractionOutcome.Text, text };
}

export function plainTextExtractor(): MediaTextExtractor {
  return {
    async extract({ bytes }: ExtractionInput): Promise<ExtractedText> {
      return { outcome: ExtractionOutcome.Text, text: new TextDecoder('utf-8').decode(bytes) };
    },
  };
}

export function workersAiExtractor({ ai }: { ai: Ai }): MediaTextExtractor {
  const textExtractor = plainTextExtractor();

  async function documentText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    if (MEDIA_HTML_MIMES.includes(input.mime.toLowerCase())) return textOutcome({ text: await htmlTextOf({ bytes: input.bytes }) });
    const converted = await ai
      .toMarkdown([{ name: input.name, blob: new Blob([input.bytes], { type: input.mime }) }])
      .catch((error: unknown) => {
        throw classifyAiError({ error });
      });
    const result = (converted as WorkersAiMarkdown)[0];
    if (result === undefined || result.data === undefined) throw new Error(MEDIA_CONVERSION_FAILED_MESSAGE);
    return textOutcome({ text: result.data });
  }

  async function imageText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    const dataUrl = `${MEDIA_DATA_URL_PREFIX}${input.mime};base64,${base64Of({ bytes: input.bytes })}`;
    const response = (await ai
      .run(MEDIA_VISION_MODEL, {
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: MEDIA_VISION_PROMPT },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        max_tokens: MEDIA_VISION_MAX_TOKENS,
      })
      .catch((error: unknown) => {
        throw classifyAiError({ error });
      })) as WorkersAiVision;
    const choice = response.choices[0];
    if (choice === undefined) throw new Error(MEDIA_CONVERSION_FAILED_MESSAGE);
    if (choice.message.content === null) return { outcome: ExtractionOutcome.NoText };
    return textOutcome({ text: choice.message.content });
  }

  async function audioText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    const transcript = (await ai
      .run(MEDIA_TRANSCRIPTION_MODEL, { audio: base64Of({ bytes: input.bytes }), language: MEDIA_TRANSCRIPTION_LANGUAGE })
      .catch((error: unknown) => {
        throw classifyAiError({ error });
      })) as WorkersAiTranscript;
    return textOutcome({ text: transcript.text });
  }

  return {
    extract(input: ExtractionInput): Promise<ExtractedText> {
      if (input.kind === MediaKind.Text) return textExtractor.extract(input);
      if (input.kind === MediaKind.Document) return documentText({ input });
      if (input.kind === MediaKind.Image) return imageText({ input });
      if (input.kind === MediaKind.Audio) return audioText({ input });
      throw new Error(MEDIA_UNSUPPORTED_KIND_MESSAGE);
    },
  };
}
