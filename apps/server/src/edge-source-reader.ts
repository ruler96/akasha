import { DATABASE_TRUE, sourceTextStatement, type SourceTextRow, type SqlDatabase } from '@akasha/core';
import type { EdgeSourceReader } from './edge-extraction-runner';

export function edgeSourceReaderOf({ database }: { database: SqlDatabase }): EdgeSourceReader {
  return {
    readSource: async ({ sourceId }) => {
      const row = await database.first<SourceTextRow>(sourceTextStatement({ sourceId }));
      if (row === null) return null;
      return { text: row.text, sensitivity: row.sensitivity, injectionSuspected: row.injectionSuspected === DATABASE_TRUE };
    },
  };
}
