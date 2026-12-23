import { DATABASE_TRUE, type IntakeRepository } from '@akasha/core';
import type { EdgeSourceReader } from './edge-extraction-runner';

export function edgeSourceReaderOf({ intakeRepository }: { intakeRepository: IntakeRepository }): EdgeSourceReader {
  return {
    readSource: async ({ sourceId }) => {
      const row = await intakeRepository.sourceTextOf({ sourceId });
      if (row === null) return null;
      return {
        text: row.text,
        contentHash: row.contentHash,
        sensitivity: row.sensitivity,
        injectionSuspected: row.injectionSuspected === DATABASE_TRUE,
      };
    },
  };
}
