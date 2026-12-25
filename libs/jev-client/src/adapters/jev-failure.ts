import { ZodError } from 'zod';
import {
  CLIENT_ERROR_STATUS_MINIMUM,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_REQUEST_TIMEOUT_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  ProviderFailureKind,
  REDIRECT_STATUS_MINIMUM,
  SERVER_ERROR_STATUS_MINIMUM,
} from '@akasha/core';
import { JEV_KEY_REJECTED_STATUS_CODES } from '../constants';
import { JevResponseOversizedError, TypeSafeStatusError } from './typesafe';

export function failureKindOfStatus({ status }: { status: number }): ProviderFailureKind {
  if (status === HTTP_REQUEST_TIMEOUT_STATUS_CODE) return ProviderFailureKind.Timeout;
  if (status === HTTP_TOO_MANY_REQUESTS_STATUS_CODE) return ProviderFailureKind.RateLimited;
  if (status === HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE) return ProviderFailureKind.Oversized;
  if (JEV_KEY_REJECTED_STATUS_CODES.includes(status)) return ProviderFailureKind.Unauthorized;
  if (status >= SERVER_ERROR_STATUS_MINIMUM) return ProviderFailureKind.ProviderDown;
  if (status >= REDIRECT_STATUS_MINIMUM && status < CLIENT_ERROR_STATUS_MINIMUM) return ProviderFailureKind.ProviderDown;
  return ProviderFailureKind.Rejected;
}

export function failureKindOfError({ error }: { error: unknown }): ProviderFailureKind {
  if (error instanceof TypeSafeStatusError) return failureKindOfStatus({ status: error.status });
  if (error instanceof JevResponseOversizedError) return ProviderFailureKind.Oversized;
  if (error instanceof ZodError || error instanceof SyntaxError) return ProviderFailureKind.Malformed;
  if (error instanceof TypeError || error instanceof DOMException) return ProviderFailureKind.Network;
  return ProviderFailureKind.Rejected;
}
