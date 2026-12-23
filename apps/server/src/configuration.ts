export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
  JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL',
  JevDailySpendCapUsd = 'JEV_DAILY_SPEND_CAP_USD',
  OpenRouterBaseUrl = 'OPENROUTER_BASE_URL',
  EmbeddingDailySpendCapUsd = 'EMBEDDING_DAILY_SPEND_CAP_USD',
}

export const MEDIA_TRANSCRIPTION_MODEL = '@cf/openai/whisper-large-v3-turbo';

export class ConfigurationError extends Error {}

export enum ExtensionOrigin {
  Prefix = 'chrome-extension://',
}

export function isExtensionOriginOf({ origin }: { origin: string | null }): boolean {
  if (origin === null) return false;
  return origin.startsWith(ExtensionOrigin.Prefix);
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

export function urlConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  const configured = requiredConfigOf({ key, value });
  if (!URL.canParse(configured)) throw new ConfigurationError(`Invalid configuration: ${key}`);
  return configured;
}

export function spendCapUsdOf({ key, value }: { key: ConfigKey; value: string | undefined }): number {
  const amount = Number(requiredConfigOf({ key, value }));
  if (Number.isNaN(amount)) throw new ConfigurationError(`Invalid configuration: ${key}`);
  return amount;
}

export enum BindingName {
  AuthorizeLimiter = 'AUTHORIZE_LIMITER',
  Brain = 'BRAIN',
  Directory = 'DIRECTORY',
  InviteLimiter = 'INVITE_LIMITER',
  MediaPreparer = 'MEDIA_PREPARER',
  OauthKv = 'OAUTH_KV',
  RegisterLimiter = 'REGISTER_LIMITER',
  TokenLimiter = 'TOKEN_LIMITER',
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

export function optionalBindingOf<Name extends BindingName>({
  env,
  name,
}: {
  env: Cloudflare.Env;
  name: Name;
}): Cloudflare.Env[Name] | undefined {
  return env[name];
}
