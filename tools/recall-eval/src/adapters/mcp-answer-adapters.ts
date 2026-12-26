import { detailOf } from '@akasha/adapter-support';
import {
  AuthenticationExpiredError,
  BoundedBodyStatus,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  protocolBodyOf,
  readBoundedText,
  type ProtocolAnswerReader,
} from '@akasha/core';
import { PROVIDER_OVERSIZED_MESSAGE, PROVIDER_RESPONSE_MAX_BYTES } from '@akasha/client';

async function textOf({ response }: { response: Response }): Promise<string> {
  if (response.body === null) return '';
  const body = await readBoundedText({ stream: response.body, maxBytes: PROVIDER_RESPONSE_MAX_BYTES });
  if (body.status === BoundedBodyStatus.Oversized) throw new Error(PROVIDER_OVERSIZED_MESSAGE);
  return body.text;
}

export function mcpAnswerReaderOf(): ProtocolAnswerReader {
  return async ({ response }) => {
    if (response.status === HTTP_UNAUTHORIZED_STATUS_CODE) throw new AuthenticationExpiredError();
    const text = await textOf({ response });
    if (!response.ok) {
      const detail = detailOf({ text });
      throw new Error(detail.length === 0 ? `Server answered ${response.status}` : `Server answered ${response.status}: ${detail}`);
    }
    return protocolBodyOf({ text, contentType: response.headers.get('content-type') });
  };
}
