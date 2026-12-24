import type { OAuthAuthRequest, OAuthProviderPort } from '@akasha/core';

const URI_SEPARATOR = ',';
const LOOPBACK_PROTOCOL = 'http:';
const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

function normalizedHostOf({ host }: { host: string }): string {
  return host.trim().toLowerCase();
}

function addressOf({ redirectUri }: { redirectUri: URL }): string {
  return `${redirectUri.origin}${redirectUri.pathname}`;
}

function trustedAddressesOf({ trustedRedirectUris }: { trustedRedirectUris: string }): string[] {
  return trustedRedirectUris
    .split(URI_SEPARATOR)
    .map((redirectUri) => redirectUri.trim())
    .filter((redirectUri) => redirectUri.length > 0)
    .map((redirectUri) => addressOf({ redirectUri: new URL(redirectUri) }));
}

function isLoopbackRedirect({ redirectUri }: { redirectUri: URL }): boolean {
  return redirectUri.protocol === LOOPBACK_PROTOCOL && LOOPBACK_HOSTNAMES.includes(redirectUri.hostname);
}

// NB ADR 0007: only the exact redirect URIs of the trusted apps, and loopback addresses, are shown plainly; trust is never granted by host alone.
export function isTrustedRedirectUri({ trustedRedirectUris, redirectUri }: { trustedRedirectUris: string; redirectUri: string }): boolean {
  const parsed = new URL(redirectUri);
  if (isLoopbackRedirect({ redirectUri: parsed })) return true;
  const hasNoQueryOrFragment = parsed.search === '' && parsed.hash === '';
  const hasNoUserInfo = parsed.username === '' && parsed.password === '';
  return hasNoQueryOrFragment && hasNoUserInfo && trustedAddressesOf({ trustedRedirectUris }).includes(addressOf({ redirectUri: parsed }));
}

// NB ADR 0007: an app whose redirect URI is not trusted is approved only when the person typed its host; the typed host is bound into the sign-in challenge.
export async function isRedirectConfirmed({
  trustedRedirectUris,
  oauth,
  authRequest,
  confirmedHost,
}: {
  trustedRedirectUris: string;
  oauth: OAuthProviderPort;
  authRequest: OAuthAuthRequest;
  confirmedHost: string | undefined;
}): Promise<boolean> {
  if (isTrustedRedirectUri({ trustedRedirectUris, redirectUri: authRequest.redirectUri })) return true;
  if (confirmedHost === undefined) return false;
  const { redirectHost } = await oauth.describeConsent({ authRequest });
  return normalizedHostOf({ host: confirmedHost }) === normalizedHostOf({ host: redirectHost });
}

export function redirectHostOf({ redirectUri }: { redirectUri: string | undefined }): string | null {
  if (redirectUri === undefined) return null;
  return new URL(redirectUri).hostname;
}
