import type { VerificationFaultCause } from '../verification-fault';
import type { VerificationVerdict, VerificationVerdictStatus } from '../verifier-port';

export type VerificationStatusFault = {
  cause: VerificationFaultCause.Status;
  status: number;
  message: string;
  detail: string | null;
  retryAfterMilliseconds: number | null;
};

export type VerificationCallFault =
  | VerificationStatusFault
  | {
      cause:
        | VerificationFaultCause.Oversized
        | VerificationFaultCause.Malformed
        | VerificationFaultCause.Network
        | VerificationFaultCause.NotConfigured
        | VerificationFaultCause.Unknown;
    };

export type VerificationFailure = Omit<Extract<VerificationVerdict, { status: VerificationVerdictStatus.Failed }>, 'status'>;

export type UnavailableReporter = ({ failure }: { failure: VerificationFailure }) => void;
