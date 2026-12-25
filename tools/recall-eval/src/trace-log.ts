import { z } from 'zod';
import { FILE_MODE, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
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

export function createTraceLog({ fileSystem, path }: { fileSystem: FileSystem; path: string }): {
  append: (entry: TraceEntry) => Promise<void>;
} {
  let pending: Promise<void> = Promise.resolve();
  return {
    append: (entry) => {
      pending = pending.then(async () => {
        await fileSystem.writeText({
          path,
          text: `${JSON.stringify(entry)}${LINE_SEPARATOR}`,
          mode: FILE_MODE,
          disposition: WriteDisposition.Append,
          symlinkPolicy: SymlinkPolicy.Follow,
        });
        await fileSystem.setMode({ path, mode: FILE_MODE });
      });
      return pending;
    },
  };
}
