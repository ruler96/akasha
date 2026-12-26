import type { VerificationFaultCause } from '../verification-fault';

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
        | VerificationFaultCause.Unknown;
    };
