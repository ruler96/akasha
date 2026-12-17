import { Domain, Sensitivity } from '@akasha/core';

export function defaultBoxIdOf({ domain, sensitivity }: { domain: Domain; sensitivity: Sensitivity }): number {
  const sensitivities = Object.values(Sensitivity);
  return Object.values(Domain).indexOf(domain) * sensitivities.length + sensitivities.indexOf(sensitivity) + 1;
}
