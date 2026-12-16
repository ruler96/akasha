import type { AuthRequest, OAuthHelpers } from '@cloudflare/workers-oauth-provider';

const HOST_SEPARATOR = ',';

function normalizedHostOf({ host }: { host: string }): string {
  return host.trim().toLowerCase();
}

function trustedHostsOf({ env }: { env: Cloudflare.Env }): string[] {
  return env.TRUSTED_REDIRECT_HOSTS.split(HOST_SEPARATOR).map((host) => normalizedHostOf({ host }));
}

export function isTrustedRedirectHost({ env, redirectHost }: { env: Cloudflare.Env; redirectHost: string }): boolean {
  return trustedHostsOf({ env }).includes(normalizedHostOf({ host: redirectHost }));
}

// NB ADR 0007: an app whose redirect host is not on the trusted list is approved only when the person typed that host; the typed host is bound into the sign-in challenge.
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
  const { redirectHost } = await helpers.describeConsent(authRequest);
  if (isTrustedRedirectHost({ env, redirectHost })) return true;
  if (confirmedHost === undefined) return false;
  return normalizedHostOf({ host: confirmedHost }) === normalizedHostOf({ host: redirectHost });
}
