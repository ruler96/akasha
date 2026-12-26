import { verifierPolicy } from '@akasha/jev-client';
import { typeSafeVerifyCostEstimatorOf } from '@akasha/jev-client/adapters';
import type { VerifyCostEstimator } from '../types/import-command.types';

export function verifyCostEstimatorOf(): VerifyCostEstimator {
  return typeSafeVerifyCostEstimatorOf({ policy: verifierPolicy });
}
