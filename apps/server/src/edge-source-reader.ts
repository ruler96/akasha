import type { IntakeRepository } from '@akasha/core';
import { type ChunkEdgeSourceReader } from './chunk-edge-source-reader-port';

export function edgeSourceReaderOf({ intakeRepository }: { intakeRepository: IntakeRepository }): ChunkEdgeSourceReader {
  return {
    readSource: async ({ sourceId }) => {
      const row = await intakeRepository.sourceTextOf({ sourceId });
      if (row === null) return null;
      return { text: row.text, contentHash: row.contentHash, sensitivity: row.sensitivity };
    },
  };
}
