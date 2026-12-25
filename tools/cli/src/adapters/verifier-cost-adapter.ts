import type { VerifyCostEstimator } from '../types/import-command.types';
import { typeSafeVerifyCostEstimatorOf } from '@akasha/jev-client/adapters';

export function verifyCostEstimatorOf(): VerifyCostEstimator {
  return typeSafeVerifyCostEstimatorOf();
}
