import { type BrainStorage } from './brain-storage-port';

export type BrainRuntime = {
  storage: BrainStorage;
  abort(reason: string): void;
  applySchema(): Promise<void>;
};
