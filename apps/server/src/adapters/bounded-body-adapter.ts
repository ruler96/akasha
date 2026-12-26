import { readBoundedText } from '@akasha/adapter-support';
import type { BoundedBodyReader } from '@akasha/core';

export function boundedBodyReaderOf(): BoundedBodyReader {
  return async ({ response, maxBytes }) => {
    if (response.body === null) return null;
    return readBoundedText({ stream: response.body, maxBytes });
  };
}
