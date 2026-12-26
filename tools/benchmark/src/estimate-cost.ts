import { MODEL_SAFETY_MARGIN_USD } from './constants';
import { readBenchmarkArguments } from './benchmark-arguments';
import { estimateAllModels, formatTable, summarizeProjection } from './model-cost';
import { loadGold } from './input';
import { nodeFetcher } from './adapters/node-adapters';
import { modelGatewayAdapterOf } from './adapters/model-gateway-adapter';
import { environmentOf } from './adapters/env';
import { nodeFileSystemOf } from './adapters/node-file-system-adapter';

const fileSystem = nodeFileSystemOf();

async function main(): Promise<void> {
  const modelGateway = modelGatewayAdapterOf({ fetcher: nodeFetcher(), environment: environmentOf() });
  const { runs, capUsd, only } = readBenchmarkArguments({ modelOfProviderId: modelGateway.modelOfProviderId });
  const golds = loadGold({ fileSystem });
  const models = await modelGateway.fetchListedModels();
  const estimates = estimateAllModels({ models, descriptors: modelGateway.models(), golds, runs, only });
  const limitUsd = capUsd - MODEL_SAFETY_MARGIN_USD;
  process.stdout.write(`${formatTable({ estimates })}\n${summarizeProjection({ estimates, capUsd, limitUsd })}\n`);
}

await main();
