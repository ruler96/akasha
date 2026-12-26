import {
  CLIENT_ERROR_STATUS_MINIMUM,
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_REQUEST_TIMEOUT_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  REDIRECT_STATUS_MINIMUM,
  SERVER_ERROR_STATUS_MINIMUM,
} from './constants';
import { ProviderFailureKind } from './provider-failure';
import type { VerificationCallFault, VerificationStatusFault } from './types/verification-fault.types';

export enum VerificationFaultCause {
  Status = 'Status',
  Oversized = 'Oversized',
  Malformed = 'Malformed',
  Network = 'Network',
  NotConfigured = 'NotConfigured',
  Unknown = 'Unknown',
}

export function failureKindOfStatus({ status }: { status: number }): ProviderFailureKind {
  if (status === HTTP_REQUEST_TIMEOUT_STATUS_CODE) return ProviderFailureKind.Timeout;
  if (status === HTTP_TOO_MANY_REQUESTS_STATUS_CODE) return ProviderFailureKind.RateLimited;
  if (status === HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE) return ProviderFailureKind.Oversized;
  if (status === HTTP_UNAUTHORIZED_STATUS_CODE || status === HTTP_FORBIDDEN_STATUS_CODE) return ProviderFailureKind.Unauthorized;
  if (status >= SERVER_ERROR_STATUS_MINIMUM) return ProviderFailureKind.ProviderDown;
  if (status >= REDIRECT_STATUS_MINIMUM && status < CLIENT_ERROR_STATUS_MINIMUM) return ProviderFailureKind.ProviderDown;
  return ProviderFailureKind.Rejected;
}

export function failureKindOfFault({ fault }: { fault: VerificationCallFault }): ProviderFailureKind {
  if (fault.cause === VerificationFaultCause.Status) return failureKindOfStatus({ status: fault.status });
  if (fault.cause === VerificationFaultCause.Oversized) return ProviderFailureKind.Oversized;
  if (fault.cause === VerificationFaultCause.Malformed) return ProviderFailureKind.Malformed;
  if (fault.cause === VerificationFaultCause.Network) return ProviderFailureKind.Network;
  if (fault.cause === VerificationFaultCause.NotConfigured) return ProviderFailureKind.NotConfigured;
  return ProviderFailureKind.Rejected;
}

export function refusalOf({ fault }: { fault: VerificationCallFault }): VerificationStatusFault | null {
  if (fault.cause !== VerificationFaultCause.Status) return null;
  if (fault.status !== HTTP_BAD_REQUEST_STATUS_CODE) return null;
  return fault;
}
