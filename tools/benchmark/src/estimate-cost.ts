import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { modelGatewayAdapterOf } from './adapters/model-gateway-adapter';
import { nodeFetcher } from './adapters/node-adapters';
import { environmentOf } from './adapters/env';
import { runEstimateCostReport } from './estimate-cost-run';

await runEstimateCostReport({
  fileSystem: nodeFileSystemOf(),
  modelGateway: modelGatewayAdapterOf({ fetcher: nodeFetcher(), environment: environmentOf() }),
});
