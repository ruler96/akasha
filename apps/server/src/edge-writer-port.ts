import { type WriteOperation } from '@akasha/core';
import { type EdgeChunk } from './types/chunk-edge-runner.types';

export type EdgeWriter = {
  operationsOf: ({
    sourceId,
    chunks,
    isComplete,
  }: {
    sourceId: string;
    chunks: EdgeChunk[];
    isComplete: boolean;
  }) => Promise<WriteOperation[]>;
};
