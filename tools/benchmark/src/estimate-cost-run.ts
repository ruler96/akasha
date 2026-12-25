import type { FileSystem } from '@akasha/core';
import { MODEL_SAFETY_MARGIN_USD } from './constants';
import { readBenchmarkArguments } from './benchmark-arguments';
import { estimateAllModels, formatTable, summarizeProjection } from './model-cost';
import { loadGold } from './input';
import type { ModelGatewayPort } from './model-gateway-port';

export async function runEstimateCostReport({
  fileSystem,
  modelGateway,
}: {
  fileSystem: FileSystem;
  modelGateway: ModelGatewayPort;
}): Promise<void> {
  const { runs, capUsd, only } = readBenchmarkArguments();
  const golds = await loadGold({ fileSystem });
  const models = await modelGateway.fetchListedModels();
  const estimates = estimateAllModels({ models, golds, runs, only });
  const limitUsd = capUsd - MODEL_SAFETY_MARGIN_USD;
  process.stdout.write(`${formatTable({ estimates })}\n${summarizeProjection({ estimates, capUsd, limitUsd })}\n`);
}
