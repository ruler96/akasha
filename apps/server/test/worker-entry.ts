import { BrainStore as ProductionBrainStore, type MediaAlarmDependencies } from '../src/brain-store';

export * from '../src/index';
export { default } from '../src/index';

let armedDependencies: MediaAlarmDependencies | null = null;

export function armMediaAlarm({ dependencies }: { dependencies: MediaAlarmDependencies | null }): void {
  armedDependencies = dependencies;
}

export class BrainStore extends ProductionBrainStore {
  protected mediaAlarmDependencies(): MediaAlarmDependencies | null {
    return armedDependencies;
  }
}
