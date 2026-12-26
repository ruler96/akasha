import { VERIFIER_ERROR_EXCERPT_MAX_LENGTH } from './constants';
import { sanitizeTextOf, sliceTextOf } from './text-parts';
import type { UnavailableReporter, VerificationCallFault, VerificationFailure } from './types/verification-fault.types';
import { failureKindOfFault, refusalOf, VerificationFaultCause } from './verification-fault';
import {
  VerificationCallStatus,
  VerificationVerdictStatus,
  type VerificationAttempt,
  type VerificationCallPort,
  type VerificationVerdict,
} from './verifier-port';

function detailOf({ fault }: { fault: VerificationCallFault }): string | null {
  if (fault.cause !== VerificationFaultCause.Status) return null;
  if (fault.detail === null) return null;
  return sanitizeTextOf({ text: sliceTextOf({ text: fault.detail, length: VERIFIER_ERROR_EXCERPT_MAX_LENGTH }) });
}

function failureOf({ fault }: { fault: VerificationCallFault }): VerificationFailure {
  return {
    failureKind: failureKindOfFault({ fault }),
    detail: detailOf({ fault }),
    retryAfterMilliseconds: fault.cause === VerificationFaultCause.Status ? fault.retryAfterMilliseconds : null,
  };
}

function verdictOfFault({
  fault,
  onUnavailable,
}: {
  fault: VerificationCallFault;
  onUnavailable: UnavailableReporter;
}): VerificationVerdict {
  const failure = failureOf({ fault });
  const refusal = refusalOf({ fault });
  if (refusal !== null) return { status: VerificationVerdictStatus.Refused, message: refusal.message, ...failure };
  if (fault.cause !== VerificationFaultCause.NotConfigured) onUnavailable({ failure });
  return { status: VerificationVerdictStatus.Failed, ...failure };
}

export function verificationAttemptOf({
  call,
  onUnavailable,
}: {
  call: VerificationCallPort;
  onUnavailable: UnavailableReporter;
}): VerificationAttempt {
  return async (input) => {
    const outcome = await call(input);
    if (outcome.status === VerificationCallStatus.Decided) return { status: VerificationVerdictStatus.Decided, decision: outcome.decision };
    return verdictOfFault({ fault: outcome.fault, onUnavailable });
  };
}
