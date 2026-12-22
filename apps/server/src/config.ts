import { localhostAllowedOrigins } from '@modelcontextprotocol/server';

const EXTENSION_ID_SEPARATOR = ',';

export enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
  TrustedExtensionIds = 'TRUSTED_EXTENSION_IDS',
  JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL',
  JevDailySpendCapUsd = 'JEV_DAILY_SPEND_CAP_USD',
  EmbeddingDailySpendCapUsd = 'EMBEDDING_DAILY_SPEND_CAP_USD',
}

export class ConfigurationError extends Error {}

export function trustedExtensionIdsOf({ env }: { env: Cloudflare.Env }): string[] {
  return presentConfigOf({ key: ConfigKey.TrustedExtensionIds, value: env.TRUSTED_EXTENSION_IDS })
    .split(EXTENSION_ID_SEPARATOR)
    .map((identifier) => identifier.trim())
    .filter((identifier) => identifier.length > 0);
}

export enum ExtensionOrigin {
  Prefix = 'chrome-extension://',
}

export function allowedOriginHostnamesOf({ trustedExtensionIds }: { trustedExtensionIds: string[] }): string[] {
  return [...localhostAllowedOrigins(), ...trustedExtensionIds];
}

export function isUntrustedExtensionOriginOf({
  origin,
  trustedExtensionIds,
}: {
  origin: string | null;
  trustedExtensionIds: string[];
}): boolean {
  if (origin === null) return false;
  if (!origin.startsWith(ExtensionOrigin.Prefix)) return false;
  return !trustedExtensionIds.includes(origin.slice(ExtensionOrigin.Prefix.length));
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

export function trustedRedirectUrisOf({ env }: { env: Cloudflare.Env }): string {
  return presentConfigOf({ key: ConfigKey.TrustedRedirectUris, value: env.TRUSTED_REDIRECT_URIS });
}

export function operatorTokenOf({ env }: { env: Cloudflare.Env }): string | undefined {
  return env.OPERATOR_TOKEN;
}

export function directoryOf({ env }: { env: Cloudflare.Env }): D1Database {
  return requiredBindingOf({ env, name: BindingName.Directory });
}

export function publicOriginOf({ env }: { env: Cloudflare.Env }): string {
  return requiredConfigOf({ key: ConfigKey.PublicOrigin, value: env.PUBLIC_ORIGIN });
}
