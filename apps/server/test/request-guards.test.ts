import { describe, expect, it } from 'vitest';
import { HttpHeader } from '../src/enums';
import { isSameOrigin } from '../src/request-guards';

const PUBLIC_ORIGIN = 'https://akasha.example';

function requestFrom({ origin }: { origin: string | null }): Request {
  const headers = new Headers();
  if (origin !== null) headers.set(HttpHeader.Origin, origin);
  return new Request(`${PUBLIC_ORIGIN}/invite`, { method: 'POST', headers });
}

describe('same origin guard', () => {
  it('accepts a request whose origin is the public origin', () => {
    expect(isSameOrigin({ request: requestFrom({ origin: PUBLIC_ORIGIN }), publicOrigin: PUBLIC_ORIGIN })).toBe(true);
  });

  it('refuses a request from another origin', () => {
    expect(isSameOrigin({ request: requestFrom({ origin: 'https://evil.example' }), publicOrigin: PUBLIC_ORIGIN })).toBe(false);
  });

  it('refuses a request without an origin header', () => {
    expect(isSameOrigin({ request: requestFrom({ origin: null }), publicOrigin: PUBLIC_ORIGIN })).toBe(false);
  });
});
