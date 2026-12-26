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
  const { runs, capUsd, only } = readBenchmarkArguments();
  const golds = loadGold({ fileSystem });
  const models = await modelGatewayAdapterOf({ fetcher: nodeFetcher(), environment: environmentOf() }).fetchListedModels();
  const estimates = estimateAllModels({ models, golds, runs, only });
  const limitUsd = capUsd - MODEL_SAFETY_MARGIN_USD;
  process.stdout.write(`${formatTable({ estimates })}\n${summarizeProjection({ estimates, capUsd, limitUsd })}\n`);
}

await main();
