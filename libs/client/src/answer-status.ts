import {
  AuthenticationExpiredError,
  BoundedBodyStatus,
  detailOf,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  parseJson,
  protocolBodyOf,
  readBoundedText,
} from '@akasha/core';
import { PROVIDER_OVERSIZED_MESSAGE, PROVIDER_RESPONSE_MAX_BYTES } from './constants';

export async function assertAnswered({ response }: { response: Response }): Promise<void> {
  if (response.status === HTTP_UNAUTHORIZED_STATUS_CODE) throw new AuthenticationExpiredError();
  if (response.ok) return;
  const detail = detailOf({ text: await bodyTextOf({ response }) });
  throw new Error(detail.length === 0 ? `Server answered ${response.status}` : `Server answered ${response.status}: ${detail}`);
}

export async function bodyTextOf({
  response,
  maxBytes = PROVIDER_RESPONSE_MAX_BYTES,
}: {
  response: Response;
  maxBytes?: number;
}): Promise<string> {
  if (response.body === null) return '';
  const body = await readBoundedText({ stream: response.body, maxBytes });
  if (body.status === BoundedBodyStatus.Oversized) throw new Error(PROVIDER_OVERSIZED_MESSAGE);
  return body.text;
}

export async function jsonOf({ response, maxBytes }: { response: Response; maxBytes?: number }): Promise<unknown> {
  return parseJson({ text: await bodyTextOf({ response, maxBytes }) });
}

export async function protocolAnswerOf({ response }: { response: Response }): Promise<unknown> {
  await assertAnswered({ response });
  return protocolBodyOf({ text: await bodyTextOf({ response }), contentType: response.headers.get('content-type') });
}
