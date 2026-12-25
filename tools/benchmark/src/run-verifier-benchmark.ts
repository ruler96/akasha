import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { verifierAdapterOf } from './adapters/verifier-adapter';
import { environmentOf } from './adapters/env';
import { verifierSpendRecorderOf } from './verifier-spend-recorder';
import { runVerifierBenchmarkReport } from './verifier-benchmark-run';

await runVerifierBenchmarkReport({
  fileSystem: nodeFileSystemOf(),
  verifierOf: ({ budget }) => verifierAdapterOf({ recordPaidCall: verifierSpendRecorderOf({ budget }), environment: environmentOf() }),
});
