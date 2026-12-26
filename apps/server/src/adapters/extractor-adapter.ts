import { DeadlineExceededError, QuotaExhaustedError, TransientExtractionError, VisionTruncatedError } from '@akasha/core';
import {
  MEDIA_BASE64_CHUNK_BYTES,
  MEDIA_AI_NOT_CONFIGURED_MESSAGE,
  MEDIA_CONVERSION_FAILED_MESSAGE,
  MEDIA_MALFORMED_ANSWER_MESSAGE,
  MEDIA_QUOTA_EXHAUSTED_PATTERN,
  MEDIA_DATA_URL_PREFIX,
  MEDIA_TRANSIENT_ERROR_PATTERN,
  MEDIA_VISION_MAX_COMPLETION_TOKENS,
  MEDIA_VISION_THINKING_ENABLED,
  MEDIA_VISION_TRUNCATED_MESSAGE,
} from '../constants';
import { z } from 'zod';
import { VisionFinishReason } from '../enums';
import { type MediaAiPort, type ProviderBudget } from '../media-ai-port';

export const MEDIA_VISION_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const MEDIA_TRANSCRIPTION_MODEL = '@cf/openai/whisper-large-v3-turbo';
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

function classifyAiError({ error }: { error: unknown }): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof DeadlineExceededError) return new TransientExtractionError(message);
  if (MEDIA_QUOTA_EXHAUSTED_PATTERN.test(message)) return new QuotaExhaustedError(message);
  if (MEDIA_TRANSIENT_ERROR_PATTERN.test(message)) return new TransientExtractionError(message);
  return error instanceof Error ? error : new Error(message);
}

function base64Of({ bytes }: { bytes: ArrayBuffer }): string {
  const view = new Uint8Array(bytes);
  const chunkCount = Math.ceil(view.length / MEDIA_BASE64_CHUNK_BYTES);
  const chunks = Array.from({ length: chunkCount }, (_, index) =>
    String.fromCharCode(...view.subarray(index * MEDIA_BASE64_CHUNK_BYTES, (index + 1) * MEDIA_BASE64_CHUNK_BYTES)),
  );
  return btoa(chunks.join(''));
}

export function mediaAiOf({ ai, budget }: { ai: Ai | undefined; budget: ProviderBudget }): MediaAiPort {
  function aiOrThrow(): Ai {
    if (ai === undefined) throw new Error(MEDIA_AI_NOT_CONFIGURED_MESSAGE);
    return ai;
  }

  function guarded<Value>({ work }: { work: Promise<Value> }): Promise<Value> {
    return budget({ work }).catch((error: unknown) => {
      throw classifyAiError({ error });
    });
  }

  return {
    async markdownOf({ name, mime, bytes }) {
      const converted = await guarded({ work: aiOrThrow().toMarkdown([{ name, blob: new Blob([bytes], { type: mime }) }]) });
      const result = parsedAnswerOf({ answer: converted, schema: MARKDOWN_SCHEMA })[0];
      if (result === undefined || result.data === undefined) throw new Error(MEDIA_CONVERSION_FAILED_MESSAGE);
      return result.data;
    },

    async visionTextOf({ mime, bytes, prompt }) {
      const dataUrl = `${MEDIA_DATA_URL_PREFIX}${mime};base64,${base64Of({ bytes })}`;
      const response = parsedAnswerOf({
        answer: await guarded({
          work: aiOrThrow().run(MEDIA_VISION_MODEL, {
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  { type: 'image_url', image_url: { url: dataUrl } },
                ],
              },
            ],
            max_completion_tokens: MEDIA_VISION_MAX_COMPLETION_TOKENS,
            chat_template_kwargs: { enable_thinking: MEDIA_VISION_THINKING_ENABLED },
          }),
        }),
        schema: VISION_SCHEMA,
      });
      const choice = response.choices[0];
      if (choice === undefined) throw new Error(MEDIA_CONVERSION_FAILED_MESSAGE);
      const isTruncated = choice.finish_reason === VisionFinishReason.Length;
      if (isTruncated) throw new VisionTruncatedError(MEDIA_VISION_TRUNCATED_MESSAGE);
      if (choice.message === undefined) throw new Error(MEDIA_MALFORMED_ANSWER_MESSAGE);
      return choice.message.content;
    },

    async transcriptOf({ bytes, language }) {
      const transcript = parsedAnswerOf({
        answer: await guarded({ work: aiOrThrow().run(MEDIA_TRANSCRIPTION_MODEL, { audio: base64Of({ bytes }), language }) }),
        schema: TRANSCRIPT_SCHEMA,
      });
      if (transcript.text === undefined) throw new Error(MEDIA_MALFORMED_ANSWER_MESSAGE);
      return transcript.text;
    },
  };
}
