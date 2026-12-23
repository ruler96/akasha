import { OPENROUTER_SAFETY_MARGIN_USD } from './constants';
import { readBenchmarkArguments } from './benchmark-arguments';
import { fetchOpenRouterModels, estimateAllModels, formatTable, summarizeProjection } from './openrouter-cost';
import { loadGold } from './input';
import { nodeFetcher } from './adapters/node-adapters';

async function main(): Promise<void> {
  const { runs, capUsd, only } = readBenchmarkArguments();
  const golds = loadGold();
  const models = await fetchOpenRouterModels({ fetcher: nodeFetcher() });
  const estimates = estimateAllModels({ models, golds, runs, only });
  const limitUsd = capUsd - OPENROUTER_SAFETY_MARGIN_USD;
  process.stdout.write(`${formatTable({ estimates })}\n${summarizeProjection({ estimates, capUsd, limitUsd })}\n`);
}

await main();
