import { ZodError } from 'zod';
import { VerificationFaultCause, type VerificationCallFault } from '@akasha/core';
import { JevResponseOversizedError, TypeSafeStatusError } from './typesafe';

export function faultOf({ error }: { error: unknown }): VerificationCallFault {
  if (error instanceof TypeSafeStatusError) {
    return {
      cause: VerificationFaultCause.Status,
      status: error.status,
      message: error.message,
      detail: error.detail,
      retryAfterMilliseconds: error.retryAfterMilliseconds,
    };
  }
  if (error instanceof JevResponseOversizedError) return { cause: VerificationFaultCause.Oversized };
  if (error instanceof ZodError || error instanceof SyntaxError) return { cause: VerificationFaultCause.Malformed };
  if (error instanceof TypeError || error instanceof DOMException) return { cause: VerificationFaultCause.Network };
  return { cause: VerificationFaultCause.Unknown };
}
