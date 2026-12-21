export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
}

export class ConfigurationError extends Error {}

export function requiredConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  if (value === undefined || value.length === 0) throw new ConfigurationError(`Missing configuration: ${key}`);
  return value;
}
