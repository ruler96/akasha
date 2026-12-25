import {
  AUTHORIZE_ROUTE,
  CODE_CHALLENGE_METHOD,
  EMPTY_SCOPE,
  INSECURE_ADDRESS_MESSAGE,
  LOOPBACK_HOSTNAMES,
  MALFORMED_ADDRESS_MESSAGE,
  MCP_ROUTE,
  OAuthParameter,
  RESPONSE_TYPE_CODE,
  SECURE_PROTOCOL,
} from './constants';

function parsedAddressOf({ address }: { address: string }): URL {
  try {
    return new URL(address);
  } catch (error) {
    throw new Error(MALFORMED_ADDRESS_MESSAGE, { cause: error });
  }
}

export function originOfAddress({ address }: { address: string }): string {
  const parsed = parsedAddressOf({ address });
  const isLoopback = LOOPBACK_HOSTNAMES.includes(parsed.hostname);
  if (parsed.protocol !== SECURE_PROTOCOL && !isLoopback) throw new Error(INSECURE_ADDRESS_MESSAGE);
  return parsed.origin;
}

export function resourceOf({ origin }: { origin: string }): string {
  return `${origin}${MCP_ROUTE}`;
}

export function authorizationAddress({
  origin,
  clientId,
  redirectUri,
  state,
  challenge,
}: {
  origin: string;
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const parameters = new URLSearchParams({
    [OAuthParameter.ResponseType]: RESPONSE_TYPE_CODE,
    [OAuthParameter.ClientId]: clientId,
    [OAuthParameter.RedirectUri]: redirectUri,
    [OAuthParameter.State]: state,
    [OAuthParameter.Scope]: EMPTY_SCOPE,
    [OAuthParameter.CodeChallenge]: challenge,
    [OAuthParameter.CodeChallengeMethod]: CODE_CHALLENGE_METHOD,
    [OAuthParameter.Resource]: resourceOf({ origin }),
  });
  return `${origin}${AUTHORIZE_ROUTE}?${parameters.toString()}`;
}
