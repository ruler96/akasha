import { JEV_INPUT_PRICE_PER_MILLION_USD } from '@akasha/jev-client';
import { verifyCostEstimatorOf as verifyCostEstimatorWithPriceOf } from '@akasha/core';
import type { VerifyCostEstimator } from '../types/import-command.types';

export function verifyCostEstimatorOf(): VerifyCostEstimator {
  return verifyCostEstimatorWithPriceOf({ pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD });
}
