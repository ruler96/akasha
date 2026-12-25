import { SPEND_LEDGER_ROW_MISSING, type FileSystem, type SpendLedger } from '@akasha/core';
import { z } from 'zod';
import { JSON_INDENT } from './constants';
import { readTextOrNull, writeText } from './file-text';

export type FileSpend = { spentUsd: number; calls: number };

const spendSchema = z.object({ spentUsd: z.number().nonnegative(), calls: z.number().int().nonnegative() });

export async function readFileSpend({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<FileSpend> {
  const text = await readTextOrNull({ fileSystem, path });
  if (text === null) return { spentUsd: SPEND_LEDGER_ROW_MISSING, calls: 0 };
  return spendSchema.parse(JSON.parse(text));
}

export async function writeFileSpend({
  fileSystem,
  path,
  spend,
}: {
  fileSystem: FileSystem;
  path: string;
  spend: FileSpend;
}): Promise<void> {
  await writeText({ fileSystem, path, text: `${JSON.stringify(spend, null, JSON_INDENT)}\n` });
}

export function fileSpendLedgerOf({ fileSystem, path }: { fileSystem: FileSystem; path: string }): SpendLedger {
  return {
    spentOn: async () => (await readFileSpend({ fileSystem, path })).spentUsd,
    totalSpentOn: async () => (await readFileSpend({ fileSystem, path })).spentUsd,
    record: async ({ costUsd }) => {
      const spend = await readFileSpend({ fileSystem, path });
      await writeFileSpend({ fileSystem, path, spend: { spentUsd: spend.spentUsd + costUsd, calls: spend.calls + 1 } });
    },
  };
}
