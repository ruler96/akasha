import { RateLimiterUnavailableError } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { DirectoryUnavailableError } from '../src/directory';
import { unavailableResponseOf } from '../src/responses';
import { SERVICE_UNAVAILABLE_TEXT } from '../src/constants';
import { HttpStatus } from '../src/enums';

describe('unavailableResponseOf', () => {
  it('answers 503 with the service unavailable text for a directory outage', async () => {
    const response = unavailableResponseOf({ error: new DirectoryUnavailableError('down') });
    expect(response.status).toBe(HttpStatus.ServiceUnavailable);
    expect(await response.text()).toBe(SERVICE_UNAVAILABLE_TEXT);
  });

  it('answers 503 with the service unavailable text for a rate limiter outage', async () => {
    const response = unavailableResponseOf({ error: new RateLimiterUnavailableError('down') });
    expect(response.status).toBe(HttpStatus.ServiceUnavailable);
    expect(await response.text()).toBe(SERVICE_UNAVAILABLE_TEXT);
  });

  it('rethrows any other error', () => {
    const failure = new Error('unrelated');
    expect(() => unavailableResponseOf({ error: failure })).toThrow(failure);
  });
});
