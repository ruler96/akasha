import {
  DeadlineExceededError,
  QuotaExhaustedError,
  TransientExtractionError,
  UnsupportedMediaError,
  VisionTruncatedError,
  type MediaTextExtractor,
} from '@akasha/core';
import { MEDIA_QUOTA_EXHAUSTED_PATTERN, MEDIA_TRANSIENT_ERROR_PATTERN } from './constants';

export function extractionFailureOf({ error }: { error: unknown }): Error {
  if (!(error instanceof Error)) return new Error(String(error));
  if (error instanceof DeadlineExceededError) return new TransientExtractionError(error.message);
  if (error instanceof UnsupportedMediaError || error instanceof VisionTruncatedError) return error;
  if (MEDIA_QUOTA_EXHAUSTED_PATTERN.test(error.message)) return new QuotaExhaustedError(error.message);
  if (MEDIA_TRANSIENT_ERROR_PATTERN.test(error.message)) return new TransientExtractionError(error.message);
  return error;
}

export function classifiedExtractorOf({ extractor }: { extractor: MediaTextExtractor }): MediaTextExtractor {
  return {
    extract: (input) =>
      extractor.extract(input).catch((error: unknown) => {
        throw extractionFailureOf({ error });
      }),
  };
}
