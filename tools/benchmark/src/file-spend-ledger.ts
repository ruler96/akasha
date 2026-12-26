import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SPEND_LEDGER_ROW_MISSING, type SpendLedger } from '@akasha/core';
import { z } from 'zod';
import { JSON_INDENT } from './constants';
import type { FileSpend } from './types/file-spend-ledger.types';

const spendSchema = z.object({ spentUsd: z.number().nonnegative(), calls: z.number().int().nonnegative() });

export function readFileSpend({ path }: { path: string }): FileSpend {
  if (!existsSync(path)) return { spentUsd: SPEND_LEDGER_ROW_MISSING, calls: 0 };
  return spendSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

export function writeFileSpend({ path, spend }: { path: string; spend: FileSpend }): void {
  writeFileSync(path, `${JSON.stringify(spend, null, JSON_INDENT)}\n`);
}

export function fileSpendLedgerOf({ path }: { path: string }): SpendLedger {
  return {
    spentOn: async () => readFileSpend({ path }).spentUsd,
    totalSpentOn: async () => readFileSpend({ path }).spentUsd,
    record: async ({ costUsd }) => {
      const spend = readFileSpend({ path });
      writeFileSpend({ path, spend: { spentUsd: spend.spentUsd + costUsd, calls: spend.calls + 1 } });
    },
  };
}
