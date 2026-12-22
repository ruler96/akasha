import { BindingName, ConfigKey, presentConfigOf, requiredBindingOf, requiredConfigOf, urlConfigOf } from './configuration';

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

export function openRouterBaseUrlOf({ env }: { env: Cloudflare.Env }): string {
  return urlConfigOf({ key: ConfigKey.OpenRouterBaseUrl, value: env.OPENROUTER_BASE_URL });
}
