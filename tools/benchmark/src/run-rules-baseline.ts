import { writeFileSync } from 'node:fs';
import { JSON_INDENT } from './constants';
import { systemClockOf } from './adapters/node-adapters';
import { loadGold } from './input';
import { RULES_REFERENCE_PATH } from './paths';
import { buildRulesBaselineReport } from './rules-baseline';

function main(): void {
  const report = buildRulesBaselineReport({ golds: loadGold(), clock: systemClockOf() });
  writeFileSync(RULES_REFERENCE_PATH, `${JSON.stringify(report, null, JSON_INDENT)}\n`);
  process.stdout.write(
    `${JSON.stringify({ strategy: report.strategy, items: report.items, metrics: report.metrics }, null, JSON_INDENT)}\n`,
  );
}

main();
