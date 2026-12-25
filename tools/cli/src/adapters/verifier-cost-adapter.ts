import type { VerifyCostEstimator } from '../import-command';
import { typeSafeVerifyCostEstimatorOf } from '@akasha/jev-client/adapters';

export function verifyCostEstimatorOf(): VerifyCostEstimator {
  return typeSafeVerifyCostEstimatorOf();
}
