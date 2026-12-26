import { describe, expect, it, vi } from 'vitest';
import { Domain, Sensitivity } from './contract';
import {
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_REQUEST_TIMEOUT_STATUS_CODE,
  HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  VERIFIER_CHARACTER_LIMIT,
} from './constants';
import { ProviderFailureKind } from './provider-failure';
import { tokensCostUsd } from './spend-ledger';
import { VerificationDecodeStatus } from './verification-answers';
import { verificationAttemptOf, verifierCallEstimatedCostUsd, verifierCostsOf, verifyCostEstimatorOf } from './verification-attempt';
import type { VerificationCallPort } from './verification-call-port';
import { failureKindOfFault, failureKindOfStatus, refusalOf, VerificationFaultCause } from './verification-fault';
import { VerificationLanguage } from './verification-language';
import { VerificationVerdictStatus } from './verifier-port';

const PRICE_PER_MILLION_USD = 2;
const INPUT_TOKENS = 500_000;
const NO_DOMAINS = Object.fromEntries(Object.values(Domain).map((domain) => [domain, 0])) as Record<Domain, number>;
const PUBLIC_FACTS = {
  domainProbabilities: NO_DOMAINS,
  sensitivity: { choice: Sensitivity.Public, probabilities: { public: 1, personal: 0, intimate: 0, secret: 0 } },
  injectionProbability: 0,
  commitmentProbability: 0,
};

function portOf({ overrides }: { overrides: Partial<VerificationCallPort> }): VerificationCallPort {
  return {
    pricePerMillionUsd: PRICE_PER_MILLION_USD,
    call: async () => ({ answers: {}, inputTokens: INPUT_TOKENS, durationMs: 1 }),
    faultOf: () => ({ cause: VerificationFaultCause.Unknown }),
    decode: () => ({ status: VerificationDecodeStatus.Decoded, facts: PUBLIC_FACTS }),
    estimateInputTokens: ({ text }) => text.length,
    ...overrides,
  };
}

describe('failureKindOfStatus', () => {
  it.each([301, 302, 307])('maps a redirect answer %i to ProviderDown, never to a decision', (status) => {
    expect(failureKindOfStatus({ status })).toBe(ProviderFailureKind.ProviderDown);
  });

  it('maps each status to its failure kind', () => {
    expect(failureKindOfStatus({ status: HTTP_UNAUTHORIZED_STATUS_CODE })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: HTTP_FORBIDDEN_STATUS_CODE })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: HTTP_BAD_REQUEST_STATUS_CODE })).toBe(ProviderFailureKind.Rejected);
    expect(failureKindOfStatus({ status: HTTP_REQUEST_TIMEOUT_STATUS_CODE })).toBe(ProviderFailureKind.Timeout);
    expect(failureKindOfStatus({ status: HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE })).toBe(ProviderFailureKind.Oversized);
    expect(failureKindOfStatus({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE })).toBe(ProviderFailureKind.RateLimited);
    expect(failureKindOfStatus({ status: HTTP_SERVICE_UNAVAILABLE_STATUS_CODE })).toBe(ProviderFailureKind.ProviderDown);
  });
});

describe('the fault of a verification call', () => {
  const statusFault = (status: number) => ({
    cause: VerificationFaultCause.Status as const,
    status,
    message: `responded ${status}`,
    detail: null,
    retryAfterMilliseconds: null,
  });

  it('maps each cause to a failure kind', () => {
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Oversized } })).toBe(ProviderFailureKind.Oversized);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Malformed } })).toBe(ProviderFailureKind.Malformed);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Network } })).toBe(ProviderFailureKind.Network);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Unknown } })).toBe(ProviderFailureKind.Rejected);
    expect(failureKindOfFault({ fault: statusFault(HTTP_TOO_MANY_REQUESTS_STATUS_CODE) })).toBe(ProviderFailureKind.RateLimited);
  });

  it('reads only a bad request as a refusal', () => {
    expect(refusalOf({ fault: statusFault(HTTP_BAD_REQUEST_STATUS_CODE) })).not.toBeNull();
    expect(refusalOf({ fault: statusFault(HTTP_UNAUTHORIZED_STATUS_CODE) })).toBeNull();
    expect(refusalOf({ fault: { cause: VerificationFaultCause.Network } })).toBeNull();
  });
});

describe('the verification attempt', () => {
  const request = { text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 10), language: VerificationLanguage.English, characterLimit: 100 };

  it('fails as not configured without calling the port when there is no key', async () => {
    const call = vi.fn();
    const attempt = verificationAttemptOf({
      key: null,
      portOf: () => portOf({ overrides: { call } }),
      recordPaidCall: async () => undefined,
    });
    expect(await attempt(request)).toMatchObject({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.NotConfigured,
    });
    expect(call).not.toHaveBeenCalled();
  });

  it('sends the text cut to the character limit and records the billed cost of the answer', async () => {
    const sent: string[] = [];
    const recorded: number[] = [];
    const attempt = verificationAttemptOf({
      key: 'k',
      portOf: () =>
        portOf({
          overrides: {
            call: async ({ text }) => {
              sent.push(text);
              return { answers: {}, inputTokens: INPUT_TOKENS, durationMs: 1 };
            },
          },
        }),
      recordPaidCall: async ({ costUsd }) => {
        recorded.push(costUsd);
      },
    });
    expect(await attempt(request)).toMatchObject({ status: VerificationVerdictStatus.Decided });
    expect(sent.map((text) => text.length)).toEqual([request.characterLimit]);
    expect(recorded).toEqual([tokensCostUsd({ tokenCount: INPUT_TOKENS, pricePerMillionUsd: PRICE_PER_MILLION_USD })]);
  });

  it('returns a refusal with the message of its fault, and records the estimate of the failed call', async () => {
    const recorded: number[] = [];
    const attempt = verificationAttemptOf({
      key: 'k',
      portOf: () =>
        portOf({
          overrides: {
            call: async () => {
              throw new Error('refused');
            },
            faultOf: () => ({
              cause: VerificationFaultCause.Status,
              status: HTTP_BAD_REQUEST_STATUS_CODE,
              message: 'responded 400',
              detail: null,
              retryAfterMilliseconds: null,
            }),
          },
        }),
      recordPaidCall: async ({ costUsd }) => {
        recorded.push(costUsd);
      },
    });
    expect(await attempt(request)).toMatchObject({ status: VerificationVerdictStatus.Refused, message: 'responded 400' });
    expect(recorded).toEqual([verifierCallEstimatedCostUsd({ pricePerMillionUsd: PRICE_PER_MILLION_USD })]);
  });

  it('fails as malformed when the answers cannot be decoded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const attempt = verificationAttemptOf({
      key: 'k',
      portOf: () => portOf({ overrides: { decode: () => ({ status: VerificationDecodeStatus.Undecodable, detail: 'missing' }) } }),
      recordPaidCall: async () => undefined,
    });
    expect(await attempt(request)).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.Malformed });
  });

  it('keeps a bounded excerpt of the status detail and the retry after of a failed call', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const attempt = verificationAttemptOf({
      key: 'k',
      portOf: () =>
        portOf({
          overrides: {
            call: async () => {
              throw new Error('limited');
            },
            faultOf: () => ({
              cause: VerificationFaultCause.Status,
              status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
              message: 'responded 429',
              detail: 'x'.repeat(1_000),
              retryAfterMilliseconds: 2_000,
            }),
          },
        }),
      recordPaidCall: async () => undefined,
    });
    const verdict = await attempt(request);
    expect(verdict).toMatchObject({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.RateLimited,
      retryAfterMilliseconds: 2_000,
    });
    expect(verdict.status === VerificationVerdictStatus.Failed && verdict.detail?.length).toBe(200);
  });
});

describe('the verification costs', () => {
  const port = portOf({ overrides: {} });

  it('prices the estimate from the tokens of each text, cut to the verifier limit', () => {
    const costs = verifierCostsOf({ port });
    const estimate = costs.estimateCostUsd({ texts: ['a'.repeat(10), 'b'.repeat(20)], language: VerificationLanguage.English });
    expect(estimate).toBeCloseTo(tokensCostUsd({ tokenCount: 30, pricePerMillionUsd: PRICE_PER_MILLION_USD }), 12);
    expect(costs.costOfUsage({ inputTokens: INPUT_TOKENS })).toBe(
      tokensCostUsd({ tokenCount: INPUT_TOKENS, pricePerMillionUsd: PRICE_PER_MILLION_USD }),
    );
  });

  it('prices only the items marked for verification', () => {
    const estimate = verifyCostEstimatorOf({ pricePerMillionUsd: PRICE_PER_MILLION_USD });
    const items = [
      { verify: true, textLength: 400 },
      { verify: false, textLength: 9000 },
      { verify: true, textLength: 1200 },
    ];
    expect(estimate({ items })).toBe(
      estimate({
        items: [
          { verify: true, textLength: 400 },
          { verify: true, textLength: 1200 },
        ],
      }),
    );
  });

  it('costs the same as an empty batch when nothing is verified', () => {
    const estimate = verifyCostEstimatorOf({ pricePerMillionUsd: PRICE_PER_MILLION_USD });
    expect(estimate({ items: [{ verify: false, textLength: 500 }] })).toBe(estimate({ items: [] }));
  });
});
