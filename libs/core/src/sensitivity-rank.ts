import { Sensitivity } from './contract';

export const SENSITIVITY_RANK: Record<Sensitivity, number> = {
  [Sensitivity.Public]: 0,
  [Sensitivity.Personal]: 1,
  [Sensitivity.Intimate]: 2,
  [Sensitivity.Secret]: 2,
};

export const SENSITIVITY_DANGEROUS_MINIMUM_RANK = SENSITIVITY_RANK[Sensitivity.Intimate];
