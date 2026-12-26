import type { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { SENSITIVITY_ORDER } from './policy';
import type { VerificationDecision } from './verifier-port';

export class TransientVerificationError extends Error {}

export class RejectedVerificationError extends Error {}

export class KeyRejectedVerificationError extends RejectedVerificationError {}

export function verifierDivergences({
  decision,
  domain,
  sensitivity,
}: {
  decision: VerificationDecision | null;
  domain: Domain;
  sensitivity: Sensitivity;
}): Divergence[] {
  if (decision === null) return [Divergence.VerifierUnavailable];
  const domainDiverges = !decision.domains.includes(domain);
  const higherSensitivity = SENSITIVITY_ORDER.indexOf(decision.sensitivity) > SENSITIVITY_ORDER.indexOf(sensitivity);
  const divergences: [boolean, Divergence][] = [
    [domainDiverges, Divergence.DomainMismatch],
    [higherSensitivity, Divergence.HigherSensitivity],
  ];
  return divergences.filter(([occurred]) => occurred).map(([, divergence]) => divergence);
}

export function verifierKeyOf({ value }: { value: string | undefined }): string | null {
  if (value === undefined) return null;
  const key = value.trim();
  if (key === '') return null;
  return key;
}
