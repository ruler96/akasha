import { describe, expect, it } from 'vitest';
import { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { verifierDivergences } from './verifier';

describe('verifierDivergences', () => {
  const decision = { domains: [Domain.Health], sensitivity: Sensitivity.Intimate, injection: false, commitment: false };

  it('flags a different domain and a higher sensitivity, never a lower one', () => {
    expect(verifierDivergences({ decision, domain: Domain.Home, sensitivity: Sensitivity.Personal })).toEqual([
      Divergence.DomainMismatch,
      Divergence.HigherSensitivity,
    ]);
    expect(verifierDivergences({ decision, domain: Domain.Health, sensitivity: Sensitivity.Secret })).toEqual([]);
  });
});
