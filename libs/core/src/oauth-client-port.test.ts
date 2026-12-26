import { describe, expect, it } from 'vitest';
import { HTTP_SERVER_ERROR_STATUS_CODE } from './constants';
import { TokenRequestFailedError, TokenRequestRefusedError, tokenFailureOf } from './oauth-client-port';

describe('tokenFailureOf', () => {
  it.each([400, 401])('classifies status %s as a refusal that keeps the status', (status) => {
    const failure = tokenFailureOf({ status });
    expect(failure).toBeInstanceOf(TokenRequestRefusedError);
    expect((failure as TokenRequestRefusedError).status).toBe(status);
  });

  it('classifies any other status as a failure', () => {
    expect(tokenFailureOf({ status: HTTP_SERVER_ERROR_STATUS_CODE })).toBeInstanceOf(TokenRequestFailedError);
  });
});
