export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
  JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL',
}

export class ConfigurationError extends Error {}

export function presentConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  if (value === undefined) throw new ConfigurationError(`Missing configuration: ${key}`);
  return value;
}

export function requiredConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  const configured = presentConfigOf({ key, value });
  if (configured.length === 0) throw new ConfigurationError(`Empty configuration: ${key}`);
  return configured;
}
