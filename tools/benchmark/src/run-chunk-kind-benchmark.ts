import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { environmentOf } from './adapters/env';
import { chunkEdgeExtractorOf, chunkKindJudgeOf } from './adapters/model-gateway-adapter';
import { runChunkKindBenchmarkReport } from './chunk-kind-benchmark-run';

await runChunkKindBenchmarkReport({
  fileSystem: nodeFileSystemOf(),
  judgeOf: ({ fetcher }) => chunkKindJudgeOf({ environment: environmentOf(), fetcher }),
  extractorOf: ({ fetcher }) => chunkEdgeExtractorOf({ environment: environmentOf(), fetcher }),
});
