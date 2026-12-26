import { systemClock } from '@akasha/clock-adapters';
import { JSON_INDENT } from './constants';
import { loadGold } from './input';
import { nodeFileSystemOf } from './adapters/node-file-system-adapter';
import { RULES_REFERENCE_PATH } from './paths';
import { buildRulesBaselineReport } from './rules-baseline';

const fileSystem = nodeFileSystemOf();

function main(): void {
  const report = buildRulesBaselineReport({ golds: loadGold({ fileSystem }), clock: systemClock });
  fileSystem.writeText({ path: RULES_REFERENCE_PATH, text: `${JSON.stringify(report, null, JSON_INDENT)}\n` });
  process.stdout.write(
    `${JSON.stringify({ strategy: report.strategy, items: report.items, metrics: report.metrics }, null, JSON_INDENT)}\n`,
  );
}

main();
