import { basename } from 'node:path';

export function shortReferenceOf({ reference }: { reference: string }): string {
  return basename(reference);
}

export function redactedReasonOf({ reason, reference }: { reason: string; reference: string }): string {
  return reason.split(reference).join(shortReferenceOf({ reference }));
}
