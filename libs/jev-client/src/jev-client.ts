import {
  AUTHORIZATION_HEADER,
  BEARER_PREFIX,
  BoundedBodyStatus,
  buildJevBody,
  CONTENT_TYPE_HEADER,
  decideByJev,
  JEV_REFUSED_STATUS_CODE,
  JEV_REQUEST_TIMEOUT_MILLISECONDS,
  JEV_RESPONSE_MAX_BYTES,
  JevResponseOversizedError,
  NO_CONTENT_TYPE_LABEL,
  parseJevResponse,
  RETRY_AFTER_HEADER,
  retryAfterMillisecondsOf,
  type PaidCallBudget,
  readBoundedText,
  sanitizeTextOf,
  sliceTextOf,
  typeSafeStatusErrorOf,
  JEV_CALL_ESTIMATED_COST_USD,
  VERIFIER_CHARACTER_LIMIT,
  VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR,
  VERIFIER_REFUSED_RETRY_MESSAGE,
  type BoundedBody,
  type JevBody,
  type JevDecision,
  type JevLanguage,
  type JevResponse,
  type PaidCallRecorder,
  TypeSafeStatusError,
} from '@akasha/core';

export type JevTransport = { url: string; fetcher: typeof fetch };

export function typeSafeTransportOf({ fetcher = fetch, url }: { fetcher?: typeof fetch; url: string }): JevTransport {
  return { url, fetcher };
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
  const { url, fetcher } = transport;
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
      retryAfterMilliseconds: retryAfterMillisecondsOf({ header: response.headers.get(RETRY_AFTER_HEADER) }),
    });
  }
  if (bounded.status === BoundedBodyStatus.Oversized) throw new JevResponseOversizedError();
  return parseJevResponse({ json: bounded.text, durationMs: performance.now() - startedAt });
}

function verifierBodyOf({ text, language, characterLimit }: { text: string; language: JevLanguage; characterLimit: number }): JevBody {
  return buildJevBody({ text: sanitizeTextOf({ text: sliceTextOf({ text, length: characterLimit }) }), language });
}

function refusedRetryCharacterLimit(): number {
  return Math.max(VERIFIER_CHARACTER_LIMIT / 2, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR);
}

async function decisionWithinLimit({
  text,
  key,
  language,
  transport,
  characterLimit,
  recordPaidCall,
}: {
  text: string;
  key: string;
  language: JevLanguage;
  transport: JevTransport;
  characterLimit: number;
  recordPaidCall: PaidCallRecorder;
}): Promise<JevDecision> {
  const { answers } = await runJev({ body: verifierBodyOf({ text, language, characterLimit }), key, transport, recordPaidCall });
  return decideByJev({ answers });
}

export async function decisionWithRefusalRetry({
  text,
  key,
  language,
  transport,
  budget,
  recordPaidCall,
}: {
  text: string;
  key: string;
  language: JevLanguage;
  transport: JevTransport;
  budget: PaidCallBudget;
  recordPaidCall: PaidCallRecorder;
}): Promise<JevDecision> {
  const request = { text, key, language, transport, recordPaidCall };
  try {
    return await decisionWithinLimit({ ...request, characterLimit: VERIFIER_CHARACTER_LIMIT });
  } catch (error) {
    const isRefused = error instanceof TypeSafeStatusError && error.status === JEV_REFUSED_STATUS_CODE;
    const isRetryableRefusal = isRefused && budget.hasCallsLeft();
    if (!isRetryableRefusal) throw error;
    console.error(VERIFIER_REFUSED_RETRY_MESSAGE, error.message);
    budget.spendCall();
  }
  return decisionWithinLimit({ ...request, characterLimit: refusedRetryCharacterLimit() });
}
