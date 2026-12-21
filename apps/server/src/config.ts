const EXTENSION_ID_SEPARATOR = ',';

export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
  TrustedExtensionIds = 'TRUSTED_EXTENSION_IDS',
  JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL',
}

export class ConfigurationError extends Error {}

export function trustedExtensionIdsOf({ env }: { env: Cloudflare.Env }): string[] {
  return presentConfigOf({ key: ConfigKey.TrustedExtensionIds, value: env.TRUSTED_EXTENSION_IDS })
    .split(EXTENSION_ID_SEPARATOR)
    .map((identifier) => identifier.trim())
    .filter((identifier) => identifier.length > 0);
}

export function presentConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  if (value === undefined) throw new ConfigurationError(`Missing configuration: ${key}`);
  return value;
}

export function requiredConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  const configured = presentConfigOf({ key, value });
  if (configured.length === 0) throw new ConfigurationError(`Empty configuration: ${key}`);
  return configured;
}

export enum BindingName {
  Brain = 'BRAIN',
  Directory = 'DIRECTORY',
}

export function requiredBindingOf<Name extends BindingName>({
  env,
  name,
}: {
  env: Cloudflare.Env;
  name: Name;
}): NonNullable<Cloudflare.Env[Name]> {
  const binding = env[name];
  if (binding === undefined) throw new ConfigurationError(`Missing binding: ${name}`);
  return binding;
}

export function directoryOf({ env }: { env: Cloudflare.Env }): D1Database {
  return requiredBindingOf({ env, name: BindingName.Directory });
}

export function publicOriginOf({ env }: { env: Cloudflare.Env }): string {
  return requiredConfigOf({ key: ConfigKey.PublicOrigin, value: env.PUBLIC_ORIGIN });
}
