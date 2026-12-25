import { estimateVerifyUsd } from '@akasha/jev-client';
import type { VerifyCostEstimator } from '../import-command';

export function verifyCostEstimatorOf(): VerifyCostEstimator {
  return estimateVerifyUsd;
}
