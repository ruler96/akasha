import { BindingName, ConfigKey, ConfigurationError, presentConfigOf, requiredConfigOf, urlConfigOf } from '../configuration';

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
