import { SPEND_LEDGER_ROW_MISSING, type SpendLedger } from '@akasha/core';
import { z } from 'zod';
import type { FileSystem } from './file-system-port';
import { JSON_INDENT } from './constants';
import type { FileSpend } from './types/file-spend-ledger.types';

const spendSchema = z.object({ spentUsd: z.number().nonnegative(), calls: z.number().int().nonnegative() });

export function readFileSpend({ path, fileSystem }: { path: string; fileSystem: FileSystem }): FileSpend {
  if (!fileSystem.exists({ path })) return { spentUsd: SPEND_LEDGER_ROW_MISSING, calls: 0 };
  return spendSchema.parse(JSON.parse(fileSystem.readText({ path })));
}

export function writeFileSpend({ path, spend, fileSystem }: { path: string; spend: FileSpend; fileSystem: FileSystem }): void {
  fileSystem.writeText({ path, text: `${JSON.stringify(spend, null, JSON_INDENT)}\n` });
}

export function fileSpendLedgerOf({ path, fileSystem }: { path: string; fileSystem: FileSystem }): SpendLedger {
  return {
    spentOn: async () => readFileSpend({ path, fileSystem }).spentUsd,
    totalSpentOn: async () => readFileSpend({ path, fileSystem }).spentUsd,
    record: async ({ costUsd }) => {
      const spend = readFileSpend({ path, fileSystem });
      writeFileSpend({ path, fileSystem, spend: { spentUsd: spend.spentUsd + costUsd, calls: spend.calls + 1 } });
    },
  };
}
