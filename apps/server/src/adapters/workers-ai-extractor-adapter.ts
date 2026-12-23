import {
  ExtractionOutcome,
  unrecognizedKindOf,
  MediaKind,
  PDF_MIME,
  QuotaExhaustedError,
  TransientExtractionError,
  UnsupportedMediaError,
  VisionTruncatedError,
  imageDimensionsOf,
  type ImageDimensions,
  type ExtractedText,
  type ExtractionInput,
  type MediaTextExtractor,
  type Pause,
  DeadlineExceededError,
  normalizeChatText,
  withProviderBudget,
  type OwnerLanguagePort,
} from '@akasha/core';
import {
  PDF_MARKDOWN_CONTENTS_HEADING_PATTERN,
  PDF_MARKDOWN_METADATA_PATTERN,
  PDF_MARKDOWN_PAGE_HEADING_PATTERN,
  PDF_MARKDOWN_TITLE_PATTERN,
  MEDIA_BASE64_CHUNK_BYTES,
  MEDIA_AI_NOT_CONFIGURED_MESSAGE,
  MEDIA_CONVERSION_FAILED_MESSAGE,
  MEDIA_MALFORMED_ANSWER_MESSAGE,
  MEDIA_PROVIDER_BUDGET_MILLISECONDS,
  MEDIA_QUOTA_EXHAUSTED_PATTERN,
  MEDIA_DATA_URL_PREFIX,
  MEDIA_HTML_MIMES,
  MEDIA_IMAGE_TOO_SMALL_MESSAGE,
  MEDIA_VISION_MIN_DIMENSION_PIXELS,
  MEDIA_TRANSIENT_ERROR_PATTERN,
  MEDIA_UNRECOGNIZED_CONTENT_PREFIX,
  MEDIA_UNSUPPORTED_KIND_MESSAGE,
  MEDIA_VISION_MAX_COMPLETION_TOKENS,
  MEDIA_VISION_MODEL,
  MEDIA_VISION_THINKING_ENABLED,
  MEDIA_VISION_TRUNCATED_MESSAGE,
} from '../constants';
import { MEDIA_TRANSCRIPTION_MODEL } from '../configuration';
import { z } from 'zod';
import { VisionFinishReason } from '../enums';
import { htmlTextOf } from '../html-text';
import { MEDIA_VISION_PROMPT } from '../media-vision.prompt';

const TRANSCRIPT_SCHEMA = z.object({ text: z.string().optional() });

const VISION_SCHEMA = z.object({
  choices: z.array(z.object({ finish_reason: z.string(), message: z.object({ content: z.string().nullable() }).optional() })),
});

const MARKDOWN_SCHEMA = z.array(z.object({ data: z.string().optional() }));

function parsedAnswerOf<Schema extends z.ZodType>({ answer, schema }: { answer: unknown; schema: Schema }): z.infer<Schema> {
  const parsed = schema.safeParse(answer);
  if (!parsed.success) throw new Error(MEDIA_MALFORMED_ANSWER_MESSAGE);
  return parsed.data;
}

export function classifyAiError({ error }: { error: unknown }): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof DeadlineExceededError) return new TransientExtractionError(message);
  if (MEDIA_QUOTA_EXHAUSTED_PATTERN.test(message)) return new QuotaExhaustedError(message);
  if (MEDIA_TRANSIENT_ERROR_PATTERN.test(message)) return new TransientExtractionError(message);
  return error instanceof Error ? error : new Error(message);
}

function tooSmallReasonOf({ dimensions }: { dimensions: ImageDimensions | null }): string | null {
  if (dimensions === null) return null;
  const isBelowVisionMinimum = Math.min(dimensions.width, dimensions.height) < MEDIA_VISION_MIN_DIMENSION_PIXELS;
  if (!isBelowVisionMinimum) return null;
  return `${MEDIA_IMAGE_TOO_SMALL_MESSAGE} (${dimensions.width}x${dimensions.height})`;
}

function base64Of({ bytes }: { bytes: ArrayBuffer }): string {
  const view = new Uint8Array(bytes);
  const chunkCount = Math.ceil(view.length / MEDIA_BASE64_CHUNK_BYTES);
  const chunks = Array.from({ length: chunkCount }, (_, index) =>
    String.fromCharCode(...view.subarray(index * MEDIA_BASE64_CHUNK_BYTES, (index + 1) * MEDIA_BASE64_CHUNK_BYTES)),
  );
  return btoa(chunks.join(''));
}

function pdfBodyTextOf({ markdown }: { markdown: string }): string {
  return markdown
    .replace(PDF_MARKDOWN_TITLE_PATTERN, '')
    .replace(PDF_MARKDOWN_METADATA_PATTERN, '')
    .replace(PDF_MARKDOWN_CONTENTS_HEADING_PATTERN, '')
    .replace(PDF_MARKDOWN_PAGE_HEADING_PATTERN, '');
}

function textOutcome({ text }: { text: string }): ExtractedText {
  if (text.trim().length === 0) return { outcome: ExtractionOutcome.NoText };
  return { outcome: ExtractionOutcome.Text, text };
}

export function plainTextExtractor(): MediaTextExtractor {
  return {
    async extract({ bytes }: ExtractionInput): Promise<ExtractedText> {
      return { outcome: ExtractionOutcome.Text, text: normalizeChatText({ text: new TextDecoder('utf-8').decode(bytes) }) };
    },
  };
}

export function workersAiExtractor({
  ai,
  pause,
  ownerLanguage,
}: {
  ai: Ai | undefined;
  pause: Pause;
  ownerLanguage: OwnerLanguagePort;
}): MediaTextExtractor {
  const textExtractor = plainTextExtractor();

  function aiOrThrow(): Ai {
    if (ai === undefined) throw new Error(MEDIA_AI_NOT_CONFIGURED_MESSAGE);
    return ai;
  }

  async function documentText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    if (MEDIA_HTML_MIMES.includes(input.mime.toLowerCase())) return textOutcome({ text: await htmlTextOf({ bytes: input.bytes }) });
    const converted = await withProviderBudget({
      work: aiOrThrow().toMarkdown([{ name: input.name, blob: new Blob([input.bytes], { type: input.mime }) }]),
      budgetMilliseconds: MEDIA_PROVIDER_BUDGET_MILLISECONDS,
      pause,
    }).catch((error: unknown) => {
      throw classifyAiError({ error });
    });
    const result = parsedAnswerOf({ answer: converted, schema: MARKDOWN_SCHEMA })[0];
    if (result === undefined || result.data === undefined) throw new Error(MEDIA_CONVERSION_FAILED_MESSAGE);
    if (input.mime.toLowerCase() === PDF_MIME) return textOutcome({ text: pdfBodyTextOf({ markdown: result.data }) });
    return textOutcome({ text: result.data });
  }

  async function imageText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    const unrecognizedKind = unrecognizedKindOf({ bytes: new Uint8Array(input.bytes) });
    if (unrecognizedKind !== null) throw new Error(`${MEDIA_UNRECOGNIZED_CONTENT_PREFIX}${unrecognizedKind}`);
    const tooSmallReason = tooSmallReasonOf({ dimensions: imageDimensionsOf({ bytes: new Uint8Array(input.bytes) }) });
    if (tooSmallReason !== null) throw new UnsupportedMediaError(tooSmallReason);
    const dataUrl = `${MEDIA_DATA_URL_PREFIX}${input.mime};base64,${base64Of({ bytes: input.bytes })}`;
    const response = parsedAnswerOf({
      answer: await withProviderBudget({
        work: aiOrThrow().run(MEDIA_VISION_MODEL, {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: MEDIA_VISION_PROMPT },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
          max_completion_tokens: MEDIA_VISION_MAX_COMPLETION_TOKENS,
          chat_template_kwargs: { enable_thinking: MEDIA_VISION_THINKING_ENABLED },
        }),
        budgetMilliseconds: MEDIA_PROVIDER_BUDGET_MILLISECONDS,
        pause,
      }).catch((error: unknown) => {
        throw classifyAiError({ error });
      }),
      schema: VISION_SCHEMA,
    });
    const choice = response.choices[0];
    if (choice === undefined) throw new Error(MEDIA_CONVERSION_FAILED_MESSAGE);
    const isTruncated = choice.finish_reason === VisionFinishReason.Length;
    if (isTruncated) throw new VisionTruncatedError(MEDIA_VISION_TRUNCATED_MESSAGE);
    if (choice.message === undefined) throw new Error(MEDIA_MALFORMED_ANSWER_MESSAGE);
    const answer = choice.message.content;
    if (answer === null) return { outcome: ExtractionOutcome.NoText };
    return textOutcome({ text: answer });
  }

  async function audioText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    const transcript = parsedAnswerOf({
      answer: await withProviderBudget({
        work: aiOrThrow().run(MEDIA_TRANSCRIPTION_MODEL, {
          audio: base64Of({ bytes: input.bytes }),
          language: (await ownerLanguage.current()).transcription,
        }),
        budgetMilliseconds: MEDIA_PROVIDER_BUDGET_MILLISECONDS,
        pause,
      }).catch((error: unknown) => {
        throw classifyAiError({ error });
      }),
      schema: TRANSCRIPT_SCHEMA,
    });
    if (transcript.text === undefined) throw new Error(MEDIA_MALFORMED_ANSWER_MESSAGE);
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
