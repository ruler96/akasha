import { BoundedBodyStatus, type BoundedBody } from '@akasha/core';
import { OUTPUT_TOO_LARGE_TEXT } from './constants';
import { HttpStatus } from './enums';

export function cappedResponseOf({ response, body }: { response: Response; body: BoundedBody | null }): Response {
  if (body === null) return response;
  if (body.status === BoundedBodyStatus.Oversized) return new Response(OUTPUT_TOO_LARGE_TEXT, { status: HttpStatus.InternalServerError });
  return new Response(body.text, response);
}
