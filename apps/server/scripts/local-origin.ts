import { DEFAULT_LOCALE, DEFAULT_TIME_ZONE, LocaleSource } from '@akasha/core';
const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

export function assertLocalOrigin({ origin }: { origin: string }): URL {
  const url = new URL(origin);
  if (!LOCAL_HOSTNAMES.includes(url.hostname)) throw new Error(`Refusing ${url.hostname}: this script only works against a local server`);
  return url;
}

export function ownerStatements({
  ownerId,
  displayName,
  credentialId,
  publicKeyHex,
  createdAt,
}: {
  ownerId: string;
  displayName: string;
  credentialId: string;
  publicKeyHex: string;
  createdAt: string;
}): string {
  return [
    `INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source) VALUES ('${ownerId}', '${displayName}', '${createdAt}', '${DEFAULT_LOCALE}', '${LocaleSource.Fallback}', '${DEFAULT_TIME_ZONE}', '${LocaleSource.Fallback}')`,
    `INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at) VALUES ('${credentialId}', '${ownerId}', X'${publicKeyHex}', 0, '["internal"]', '${createdAt}')`,
  ].join('; ');
}
