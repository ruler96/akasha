import { describe, expect, it } from 'vitest';
import { authorizationAddress, originOfAddress, resourceOf } from '../src/oauth-address';
import { INSECURE_ADDRESS_MESSAGE, MALFORMED_ADDRESS_MESSAGE, MCP_ROUTE, OAuthParameter } from '../src/constants';

describe('oauth address helpers', () => {
  it('returns the origin of a secure address', () => {
    expect(originOfAddress({ address: 'https://akasha.example/mcp?x=1' })).toBe('https://akasha.example');
  });

  it('allows plain http only for a loopback address', () => {
    expect(originOfAddress({ address: 'http://localhost:8787/mcp' })).toBe('http://localhost:8787');
    expect(() => originOfAddress({ address: 'http://akasha.example' })).toThrow(INSECURE_ADDRESS_MESSAGE);
  });

  it('refuses an address that is not a URL', () => {
    expect(() => originOfAddress({ address: 'akasha' })).toThrow(MALFORMED_ADDRESS_MESSAGE);
  });

  it('names the MCP resource under the origin', () => {
    expect(resourceOf({ origin: 'https://akasha.example' })).toBe(`https://akasha.example${MCP_ROUTE}`);
  });

  it('builds the authorization address with the PKCE and resource parameters', () => {
    const address = new URL(
      authorizationAddress({
        origin: 'https://akasha.example',
        clientId: 'client-1',
        redirectUri: 'http://127.0.0.1:9000/callback',
        state: 'state-1',
        challenge: 'challenge-1',
      }),
    );
    expect(address.origin + address.pathname).toBe('https://akasha.example/authorize');
    expect(address.searchParams.get(OAuthParameter.CodeChallengeMethod)).toBe('S256');
    expect(address.searchParams.get(OAuthParameter.Resource)).toBe(`https://akasha.example${MCP_ROUTE}`);
    expect(address.searchParams.get(OAuthParameter.ResponseType)).toBe('code');
  });
});
