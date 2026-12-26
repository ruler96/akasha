import { type ServerEnvironment } from '../types/server-environment.types';

enum ConfigKey {
  PublicOrigin = 'PUBLIC_ORIGIN',
  TrustedRedirectUris = 'TRUSTED_REDIRECT_URIS',
  JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL',
  JevDailySpendCapUsd = 'JEV_DAILY_SPEND_CAP_USD',
  OpenRouterBaseUrl = 'OPENROUTER_BASE_URL',
  EmbeddingDailySpendCapUsd = 'EMBEDDING_DAILY_SPEND_CAP_USD',
  EdgeDailySpendCapUsd = 'EDGE_DAILY_SPEND_CAP_USD',
  EdgeTotalSpendCapUsd = 'EDGE_TOTAL_SPEND_CAP_USD',
}

enum BindingName {
  Brain = 'BRAIN',
  Directory = 'DIRECTORY',
  OauthKv = 'OAUTH_KV',
}

class ConfigurationError extends Error {}

function presentConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  if (value === undefined) throw new ConfigurationError(`Missing configuration: ${key}`);
  return value;
}

function requiredConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  const configured = presentConfigOf({ key, value });
  if (configured.length === 0) throw new ConfigurationError(`Empty configuration: ${key}`);
  return configured;
}

function urlConfigOf({ key, value }: { key: ConfigKey; value: string | undefined }): string {
  const configured = requiredConfigOf({ key, value });
  if (!URL.canParse(configured)) throw new ConfigurationError(`Invalid configuration: ${key}`);
  return configured;
}

function requiredBindingOf<Value>({ name, value }: { name: BindingName; value: Value | undefined }): Value {
  if (value === undefined) throw new ConfigurationError(`Missing binding: ${name}`);
  return value;
}

function spendCapUsdOf({ key, value }: { key: ConfigKey; value: string | undefined }): number {
  const amount = Number(requiredConfigOf({ key, value }));
  if (Number.isNaN(amount)) throw new ConfigurationError(`Invalid configuration: ${key}`);
  return amount;
}

export function serverEnvironmentOf({ env }: { env: Cloudflare.Env }): ServerEnvironment<Cloudflare.Env> {
  return {
    configuration: () => ({
      trustedRedirectUris: presentConfigOf({ key: ConfigKey.TrustedRedirectUris, value: env.TRUSTED_REDIRECT_URIS }),
      operatorToken: env.OPERATOR_TOKEN === undefined ? null : env.OPERATOR_TOKEN,
      publicOrigin: requiredConfigOf({ key: ConfigKey.PublicOrigin, value: env.PUBLIC_ORIGIN }),
      modelGatewayBaseUrl: urlConfigOf({ key: ConfigKey.OpenRouterBaseUrl, value: env.OPENROUTER_BASE_URL }),
    }),
    verifierApiKey: () => env.TYPESAFE_API_KEY,
    verifierSystemUrl: () => requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: env.JEV_SYSTEM_ONE_URL }),
    verifierDailySpendCapUsd: () => spendCapUsdOf({ key: ConfigKey.JevDailySpendCapUsd, value: env.JEV_DAILY_SPEND_CAP_USD }),
    embeddingDailySpendCapUsd: () => spendCapUsdOf({ key: ConfigKey.EmbeddingDailySpendCapUsd, value: env.EMBEDDING_DAILY_SPEND_CAP_USD }),
    edgeDailySpendCapUsd: () => spendCapUsdOf({ key: ConfigKey.EdgeDailySpendCapUsd, value: env.EDGE_DAILY_SPEND_CAP_USD }),
    edgeTotalSpendCapUsd: () => spendCapUsdOf({ key: ConfigKey.EdgeTotalSpendCapUsd, value: env.EDGE_TOTAL_SPEND_CAP_USD }),
    directoryBinding: () => requiredBindingOf({ name: BindingName.Directory, value: env.DIRECTORY }),
    oauthKvBinding: () => requiredBindingOf({ name: BindingName.OauthKv, value: env.OAUTH_KV }),
    brainBinding: () => requiredBindingOf({ name: BindingName.Brain, value: env.BRAIN }),
  };
}
