import { appendFile, chmod } from 'node:fs/promises';
import { z } from 'zod';
import { FILE_MODE } from '@akasha/cli/src/constants';
import { LINE_SEPARATOR } from './constants';

export const traceEntrySchema = z.object({
  at: z.string(),
  agent: z.string().nullable(),
  question: z.string().nullable(),
  tool: z.string(),
  args: z.record(z.string(), z.unknown()),
  sourceIds: z.array(z.string()),
  bytes: z.number(),
  milliseconds: z.number(),
  status: z.number(),
});

export type TraceEntry = z.infer<typeof traceEntrySchema>;

export function createTraceLog({ path }: { path: string }): { append: (entry: TraceEntry) => Promise<void> } {
  let pending: Promise<void> = Promise.resolve();
  return {
    append: (entry) => {
      pending = pending.then(async () => {
        await appendFile(path, `${JSON.stringify(entry)}${LINE_SEPARATOR}`, { mode: FILE_MODE });
        await chmod(path, FILE_MODE);
      });
      return pending;
    },
  };
}
