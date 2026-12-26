import type { BenchmarkModel } from '../constants';

export type ModelEstimate = {
  model: BenchmarkModel;
  name: string;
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
