import { BrainStore as ProductionBrainStore } from '../src/brain-store';

export * from '../src/index';
export { default } from '../src/index';

export class BrainStore extends ProductionBrainStore {
  async alarm(): Promise<void> {}
}
