import { BoundedBodyStatus, readBoundedText } from '@akasha/core';
import { BRAIN_OUTPUT_MAX_BYTES, OUTPUT_TOO_LARGE_TEXT } from './constants';
import { HttpStatus } from './enums';

export async function cappedResponseOf({ response }: { response: Response }): Promise<Response> {
  if (response.body === null) return response;
  const bounded = await readBoundedText({ stream: response.body, maxBytes: BRAIN_OUTPUT_MAX_BYTES });
  if (bounded.status === BoundedBodyStatus.Oversized)
    return new Response(OUTPUT_TOO_LARGE_TEXT, { status: HttpStatus.InternalServerError });
  return new Response(bounded.text, response);
}
