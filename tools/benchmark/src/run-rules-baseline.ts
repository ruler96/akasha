import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import type { FileSystem } from '@akasha/core';
import { JSON_INDENT } from './constants';
import { writeText } from './file-text';
import { loadGold } from './input';
import { RULES_REFERENCE_PATH } from './paths';
import { buildRulesBaselineReport } from './rules-baseline';

async function main({ fileSystem }: { fileSystem: FileSystem }): Promise<void> {
  const report = buildRulesBaselineReport({ golds: await loadGold({ fileSystem }) });
  await writeText({ fileSystem, path: RULES_REFERENCE_PATH, text: `${JSON.stringify(report, null, JSON_INDENT)}\n` });
  process.stdout.write(
    `${JSON.stringify({ strategy: report.strategy, items: report.items, metrics: report.metrics }, null, JSON_INDENT)}\n`,
  );
}

await main({ fileSystem: nodeFileSystemOf() });
