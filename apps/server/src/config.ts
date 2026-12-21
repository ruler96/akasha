export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
  JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL',
  JevDailySpendCapUsd = 'JEV_DAILY_SPEND_CAP_USD',
  EmbeddingDailySpendCapUsd = 'EMBEDDING_DAILY_SPEND_CAP_USD',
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

export function spendCapUsdOf({ key, value }: { key: ConfigKey; value: string | undefined }): number {
  const amount = Number(requiredConfigOf({ key, value }));
  if (Number.isNaN(amount)) throw new ConfigurationError(`Invalid configuration: ${key}`);
  return amount;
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
