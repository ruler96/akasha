import type { TimedRequestInit } from '@akasha/core';
import { parseJson } from '@akasha/adapter-support';
import { bodyTextOf } from './answer-status';

export function timedInit({ init, timeoutMilliseconds }: { init: RequestInit; timeoutMilliseconds: number }): TimedRequestInit {
  return { ...init, timeoutMilliseconds };
}

export async function jsonOf({ response, maxBytes }: { response: Response; maxBytes?: number }): Promise<unknown> {
  return parseJson({ text: await bodyTextOf({ response, maxBytes }) });
}
