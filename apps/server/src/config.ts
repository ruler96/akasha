export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
}

export class ConfigurationError extends Error {}

export function requiredConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  if (value === undefined) throw new ConfigurationError(`Missing configuration: ${key}`);
  return value;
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
