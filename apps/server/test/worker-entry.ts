import type { Embedder } from '@akasha/core';
import type { MediaAlarmDependencies } from '../src/brain-store';
import { BrainStore as ProductionBrainStore } from '../src/index';
import { HASHING_EMBEDDER } from './hashing-embedder';

export * from '../src/index';
export { default } from '../src/index';

let armedDependencies: MediaAlarmDependencies | null = null;
let armedSourceEmbedder: Embedder = HASHING_EMBEDDER;

export function armMediaAlarm({ dependencies }: { dependencies: MediaAlarmDependencies | null }): void {
  armedDependencies = dependencies;
}

export function armSourceEmbedder({ embedder }: { embedder: Embedder }): void {
  armedSourceEmbedder = embedder;
}

export class BrainStore extends ProductionBrainStore {
  protected mediaAlarmDependencies(): MediaAlarmDependencies | null {
    return armedDependencies;
  }

  protected sourceEmbedder(): Embedder {
    return armedSourceEmbedder;
  }
}
