import { ConfigKey, presentConfigOf, requiredConfigOf, urlConfigOf } from '../configuration';
import type { ServerConfiguration } from '../server-configuration';

export function serverConfigurationOf({ env }: { env: Cloudflare.Env }): ServerConfiguration {
  return {
    trustedRedirectUris: presentConfigOf({ key: ConfigKey.TrustedRedirectUris, value: env.TRUSTED_REDIRECT_URIS }),
    operatorToken: env.OPERATOR_TOKEN === undefined ? null : env.OPERATOR_TOKEN,
    publicOrigin: requiredConfigOf({ key: ConfigKey.PublicOrigin, value: env.PUBLIC_ORIGIN }),
    modelGatewayBaseUrl: urlConfigOf({ key: ConfigKey.OpenRouterBaseUrl, value: env.OPENROUTER_BASE_URL }),
  };
}
