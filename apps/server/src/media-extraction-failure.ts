import {
  DeadlineExceededError,
  QuotaExhaustedError,
  TransientExtractionError,
  UnsupportedMediaError,
  VisionTruncatedError,
} from '@akasha/core';
import type { MediaAiPort } from './media-ai-port';
import { MEDIA_QUOTA_EXHAUSTED_PATTERN, MEDIA_TRANSIENT_ERROR_PATTERN } from './constants';

export function extractionFailureOf({ error }: { error: unknown }): Error {
  if (!(error instanceof Error)) return new Error(String(error));
  if (error instanceof DeadlineExceededError) return new TransientExtractionError(error.message);
  if (error instanceof UnsupportedMediaError || error instanceof VisionTruncatedError) return error;
  if (MEDIA_QUOTA_EXHAUSTED_PATTERN.test(error.message)) return new QuotaExhaustedError(error.message);
  if (MEDIA_TRANSIENT_ERROR_PATTERN.test(error.message)) return new TransientExtractionError(error.message);
  return error;
}

export function classifiedMediaAiOf({ ai }: { ai: MediaAiPort }): MediaAiPort {
  function classified<Value>({ work }: { work: () => Promise<Value> }): Promise<Value> {
    return work().catch((error: unknown) => {
      throw extractionFailureOf({ error });
    });
  }

  return {
    markdownOf: (input) => classified({ work: () => ai.markdownOf(input) }),
    visionTextOf: (input) => classified({ work: () => ai.visionTextOf(input) }),
    transcriptOf: (input) => classified({ work: () => ai.transcriptOf(input) }),
  };
}
