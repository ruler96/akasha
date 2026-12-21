import type { AuthRequest, OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { ConfigKey, requiredConfigOf } from './config';

const URI_SEPARATOR = ',';
const LOOPBACK_PROTOCOL = 'http:';
const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

function normalizedHostOf({ host }: { host: string }): string {
  return host.trim().toLowerCase();
}

function addressOf({ redirectUri }: { redirectUri: URL }): string {
  return `${redirectUri.origin}${redirectUri.pathname}`;
}

function trustedAddressesOf({ env }: { env: Cloudflare.Env }): string[] {
  return requiredConfigOf({ key: ConfigKey.TrustedRedirectUris, value: env.TRUSTED_REDIRECT_URIS })
    .split(URI_SEPARATOR)
    .map((redirectUri) => redirectUri.trim())
    .filter((redirectUri) => redirectUri.length > 0)
    .map((redirectUri) => addressOf({ redirectUri: new URL(redirectUri) }));
}

function isLoopbackRedirect({ redirectUri }: { redirectUri: URL }): boolean {
  return redirectUri.protocol === LOOPBACK_PROTOCOL && LOOPBACK_HOSTNAMES.includes(redirectUri.hostname);
}

// NB ADR 0007: only the exact redirect URIs of the trusted apps, and loopback addresses, are shown plainly; trust is never granted by host alone.
export function isTrustedRedirectUri({ env, redirectUri }: { env: Cloudflare.Env; redirectUri: string }): boolean {
  const parsed = new URL(redirectUri);
  if (isLoopbackRedirect({ redirectUri: parsed })) return true;
  const hasNoQueryOrFragment = parsed.search === '' && parsed.hash === '';
  const hasNoUserInfo = parsed.username === '' && parsed.password === '';
  return hasNoQueryOrFragment && hasNoUserInfo && trustedAddressesOf({ env }).includes(addressOf({ redirectUri: parsed }));
}

// NB ADR 0007: an app whose redirect URI is not trusted is approved only when the person typed its host; the typed host is bound into the sign-in challenge.
export async function isRedirectConfirmed({
  env,
  helpers,
  authRequest,
  confirmedHost,
}: {
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  authRequest: AuthRequest;
  confirmedHost: string | undefined;
}): Promise<boolean> {
  if (isTrustedRedirectUri({ env, redirectUri: authRequest.redirectUri })) return true;
  if (confirmedHost === undefined) return false;
  const { redirectHost } = await helpers.describeConsent(authRequest);
  return normalizedHostOf({ host: confirmedHost }) === normalizedHostOf({ host: redirectHost });
}
