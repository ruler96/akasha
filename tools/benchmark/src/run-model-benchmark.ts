import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { modelGatewayAdapterOf } from './adapters/model-gateway-adapter';
import { nodeFetcher } from './adapters/node-adapters';
import { environmentOf } from './adapters/env';
import { runModelBenchmarkReport } from './model-benchmark-run';

await runModelBenchmarkReport({
  fileSystem: nodeFileSystemOf(),
  modelGateway: modelGatewayAdapterOf({ fetcher: nodeFetcher(), environment: environmentOf() }),
});
