import { PreparationStatus } from './constants';
import type { ServiceState } from './types/media-service.types';
import type { PreparationMachine } from './types/preparation-machine.types';

export function createPreparationMachine(): PreparationMachine {
  const state: ServiceState = {
    status: PreparationStatus.Idle,
    reason: null,
    receivedBytes: 0,
    isUploading: false,
    generation: 0,
    renditions: [],
    note: null,
    pageBatch: null,
    work: null,
  };
  const isCurrent = ({ generation }: { generation: number }): boolean => generation === state.generation;
  const isIdle = (): boolean => state.status === PreparationStatus.Idle;
  const isNextBatch = ({ fromPage }: { fromPage: number }): boolean => state.pageBatch !== null && state.pageBatch.nextPage === fromPage;

  return {
    current: () => state,
    canReceive: ({ offset }) => offset === state.receivedBytes && !state.isUploading && isIdle(),
    beginUpload: () => {
      state.isUploading = true;
    },
    completeUpload: ({ receivedBytes }) => {
      state.receivedBytes = receivedBytes;
      state.isUploading = false;
    },
    cancelUpload: () => {
      state.isUploading = false;
    },
    canStart: ({ size, fromPage }) =>
      (isIdle() || (state.status === PreparationStatus.Done && isNextBatch({ fromPage }))) &&
      !state.isUploading &&
      size === state.receivedBytes,
    canTile: ({ size }) => isIdle() && !state.isUploading && size === state.receivedBytes,
    markRunning: () => {
      state.status = PreparationStatus.Running;
      return state.generation;
    },
    attachWork: ({ work }) => {
      state.work = work;
    },
    isStale: ({ generation }) => !isCurrent({ generation }),
    completePreparation: ({ generation, renditions, note, pageBatch }) => {
      if (!isCurrent({ generation })) return;
      state.renditions = renditions;
      state.note = note;
      state.pageBatch = pageBatch;
      state.status = PreparationStatus.Done;
    },
    completeTiling: ({ generation, renditions }) => {
      if (!isCurrent({ generation })) return;
      state.renditions = renditions;
      state.status = PreparationStatus.Done;
    },
    failPreparation: ({ generation, reason }) => {
      if (!isCurrent({ generation })) return;
      state.reason = reason;
      state.status = PreparationStatus.Failed;
    },
    startWipe: () => {
      state.generation += 1;
      return state.work;
    },
    finishWipe: () => {
      state.status = PreparationStatus.Idle;
      state.reason = null;
      state.receivedBytes = 0;
      state.renditions = [];
      state.note = null;
      state.pageBatch = null;
    },
  };
}
