import {
  AUTHORIZATION_HEADER,
  BEARER_PREFIX,
  BoundedBodyStatus,
  HTTP_BAD_REQUEST_STATUS_CODE,
  type Clock,
  CONTENT_TYPE_HEADER,
  NO_CONTENT_TYPE_LABEL,
  RETRY_AFTER_HEADER,
  type PaidCallBudget,
  type VerificationDecision,
  readBoundedText,
  retryAfterMillisecondsOf,
  type BoundedBody,
  type VerificationQuestionTexts,
  type PaidCallRecorder,
  withRefusalRetry,
} from '@akasha/core';
import { decideByJev } from './jev';
import type { JevBody } from '../types/jev.types';
import { verifierBodyOf } from './verification-cost';
import { JEV_REQUEST_TIMEOUT_MILLISECONDS, JEV_RESPONSE_MAX_BYTES, VERIFIER_REFUSED_RETRY_MESSAGE } from '../constants';
import { JEV_CALL_ESTIMATED_COST_USD } from '../constants';
import { JevResponseOversizedError, parseJevResponse, typeSafeStatusErrorOf, TypeSafeStatusError } from './typesafe';
import type { JevResponse } from '../types/typesafe.types';
import type { JevTransport } from '../types/jev-client.types';

export function typeSafeTransportOf({ clock, fetcher, url }: { clock: Clock; fetcher: typeof fetch; url: string }): JevTransport {
  return { clock, url, fetcher };
}

function contentTypeOf({ response }: { response: Response }): string {
  const contentType = response.headers.get(CONTENT_TYPE_HEADER);
  return contentType === null ? NO_CONTENT_TYPE_LABEL : contentType;
}

async function boundedTextOf({ response }: { response: Response }): Promise<BoundedBody> {
  if (response.body === null) return { status: BoundedBodyStatus.Complete, text: '' };
  return readBoundedText({ stream: response.body, maxBytes: JEV_RESPONSE_MAX_BYTES });
}

export async function runJev({
  body,
  key,
  transport,
  recordPaidCall,
}: {
  body: JevBody;
  key: string;
  transport: JevTransport;
  recordPaidCall: PaidCallRecorder;
}): Promise<JevResponse> {
  const response = await requestJev({ body, key, transport }).catch(async (error: unknown) => {
    await recordPaidCall({ costUsd: JEV_CALL_ESTIMATED_COST_USD });
    throw error;
  });
  await recordPaidCall({ costUsd: response.costUsd });
  return response;
}

async function requestJev({ body, key, transport }: { body: JevBody; key: string; transport: JevTransport }): Promise<JevResponse> {
  const startedAt = performance.now();
  const { url, fetcher, clock } = transport;
  const response = await fetcher(url, {
    method: 'POST',
    headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${key}`, [CONTENT_TYPE_HEADER]: 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(JEV_REQUEST_TIMEOUT_MILLISECONDS),
  });
  const bounded = await boundedTextOf({ response });
  const text = bounded.status === BoundedBodyStatus.Complete ? bounded.text : '';
  if (!response.ok) {
    throw typeSafeStatusErrorOf({
      status: response.status,
      json: text,
      contentType: contentTypeOf({ response }),
      retryAfterMilliseconds: retryAfterMillisecondsOf({
        header: response.headers.get(RETRY_AFTER_HEADER),
        nowMilliseconds: clock.now(),
      }),
    });
  }
  if (bounded.status === BoundedBodyStatus.Oversized) throw new JevResponseOversizedError();
  return parseJevResponse({ json: bounded.text, durationMs: performance.now() - startedAt });
}

async function decisionWithinLimit({
  text,
  key,
  questionTexts,
  transport,
  characterLimit,
  recordPaidCall,
}: {
  text: string;
  key: string;
  questionTexts: VerificationQuestionTexts;
  transport: JevTransport;
  characterLimit: number;
  recordPaidCall: PaidCallRecorder;
}): Promise<VerificationDecision> {
  const { answers } = await runJev({ body: verifierBodyOf({ text, questionTexts, characterLimit }), key, transport, recordPaidCall });
  return decideByJev({ answers });
}

function isJevRefusal(error: unknown): error is TypeSafeStatusError {
  return error instanceof TypeSafeStatusError && error.status === HTTP_BAD_REQUEST_STATUS_CODE;
}

export async function decisionWithRefusalRetry({
  text,
  key,
  questionTexts,
  transport,
  budget,
  recordPaidCall,
}: {
  text: string;
  key: string;
  questionTexts: VerificationQuestionTexts;
  transport: JevTransport;
  budget: PaidCallBudget;
  recordPaidCall: PaidCallRecorder;
}): Promise<VerificationDecision> {
  return withRefusalRetry({
    attempt: ({ characterLimit }) => decisionWithinLimit({ text, key, questionTexts, transport, characterLimit, recordPaidCall }),
    isRefusal: isJevRefusal,
    budget,
    onRefusal: ({ error }) => console.error(VERIFIER_REFUSED_RETRY_MESSAGE, error.message),
  });
}
