import { describe, expect, it } from 'vitest';
import { isRefusedUpload } from '../src/media-upload-failure';

describe('classifying a failed upload step', () => {
  it.each([10024, 10025])('refuses an upload when the storage reports code %i', (errorCode) => {
    expect(isRefusedUpload({ errorCode })).toBe(true);
  });

  it.each([10001, null])('keeps an upload retryable when the storage reports %s', (errorCode) => {
    expect(isRefusedUpload({ errorCode })).toBe(false);
  });
});
