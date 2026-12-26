import type { ModelOrigin } from '../constants';

export type ModelEstimate = {
  model: string;
  name: string;
  origin: ModelOrigin;
  variablePrice: boolean;
  supportsReasoning: boolean;
  inputPricePerMillion: number;
  outputPricePerMillion: number;
  inputTokensPerRun: number;
  outputTokensPerRun: number;
  costPerRunUsd: number;
  totalCostUsd: number;
  costPerThousandItemsUsd: number;
};
