import { LOOPBACK_HOST, Tool, mediaTransferPolicyOf, type BackoffPolicy, type TransferTimeoutPolicy } from '@akasha/core';
export enum EnvironmentVariable {
  Url = 'AKASHA_URL',
  Token = 'AKASHA_TOKEN',
  KeychainService = 'AKASHA_KEYCHAIN_SERVICE',
  OpenProgram = 'AKASHA_OPEN_PROGRAM',
}

export const BATCH_TOOL_NAMES: string[] = [Tool.ImportSources, Tool.RestoreRecords, Tool.ExportRecords, Tool.AttachMedia];
export const MCP_ACCEPT_HEADER = 'application/json, text/event-stream';

export const BEARER_SCHEME = 'Bearer';
export const JSON_CONTENT_TYPE = 'application/json';
export const MEDIA_ROUTE_SEGMENT = 'media';
export const UPLOADS_SEGMENT = 'uploads';
export const MEDIA_REQUEST_TIMEOUT_MILLISECONDS = 120 * 1000;
export const MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND = 125 * 1000;

export const MEDIA_TRANSFER_TIMEOUT: TransferTimeoutPolicy = {
  baseMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS,
  floorBytesPerSecond: MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND,
};

export const MEDIA_TRANSFER_POLICY = mediaTransferPolicyOf({ transferTimeout: MEDIA_TRANSFER_TIMEOUT });

export const SERVER_ERROR_MAX_RETRIES = 3;

export enum HttpMethod {
  Put = 'PUT',
}

export const RATE_LIMIT_BASE_DELAY_MILLISECONDS = 2 * 1000;

export const RATE_LIMIT_MAX_DELAY_MILLISECONDS = 60 * 1000;

export const RATE_LIMIT_BACKOFF: BackoffPolicy = {
  baseDelayMilliseconds: RATE_LIMIT_BASE_DELAY_MILLISECONDS,
  maxDelayMilliseconds: RATE_LIMIT_MAX_DELAY_MILLISECONDS,
};

export const RATE_LIMIT_MAX_RETRIES = 12;

export const PROVIDER_RESPONSE_MAX_BYTES = 64 * 1024 * 1024;

export const PROVIDER_FAILURE_LIMIT = 3;

export enum OAuthParameter {
  ResponseType = 'response_type',
  ClientId = 'client_id',
  RedirectUri = 'redirect_uri',
  State = 'state',
  Scope = 'scope',
  CodeChallenge = 'code_challenge',
  CodeChallengeMethod = 'code_challenge_method',
  Resource = 'resource',
  GrantType = 'grant_type',
  Code = 'code',
  CodeVerifier = 'code_verifier',
  RefreshToken = 'refresh_token',
  Error = 'error',
}

export enum GrantType {
  AuthorizationCode = 'authorization_code',
  RefreshToken = 'refresh_token',
}

export const MCP_ROUTE = '/mcp';

export const REGISTER_ROUTE = '/register';

export const AUTHORIZE_ROUTE = '/authorize';

export const TOKEN_ROUTE = '/token';

export { LOOPBACK_HOST };

export const REQUEST_TIMEOUT_MILLISECONDS = 20 * 1000;

export const BATCH_REQUEST_TIMEOUT_MILLISECONDS = 120 * 1000;

export const TOKEN_REQUEST_TIMEOUT_MILLISECONDS = 45 * 1000;

export const TIMEOUT_ERROR_NAME = 'TimeoutError';

export const MILLISECONDS_PER_SECOND = 1000;

export const CODE_CHALLENGE_METHOD = 'S256';

export const RESPONSE_TYPE_CODE = 'code';

export const NO_CLIENT_AUTHENTICATION = 'none';

export const EMPTY_SCOPE = '';

export const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';

export const LOOPBACK_HOSTNAMES = ['localhost', LOOPBACK_HOST, '[::1]'];

export const SECURE_PROTOCOL = 'https:';

export const INSECURE_ADDRESS_MESSAGE = 'The address must use https, except for a loopback address';

export const PROVIDER_TIMEOUT_MESSAGE = 'The akasha server did not answer in time: run the same command again';

export const PROVIDER_UNREACHABLE_MESSAGE =
  'Could not reach the akasha server: check the address and your network, then run the same command again';

export const PROVIDER_OVERSIZED_MESSAGE =
  'The akasha server answered with more data than the CLI accepts: run the same command again, or report it if it repeats';

export const PROVIDER_UNAVAILABLE_MESSAGE =
  'The akasha server did not answer several times in a row, so this run stopped sending requests: run the same command again later';

export const MALFORMED_ADDRESS_MESSAGE = 'The address is not a valid URL: pass it in full, for example https://akasha.example';
