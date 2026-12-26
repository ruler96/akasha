import { type PageBatch } from '@akasha/core';
import { type StartRequest, type TilesRequest } from './types/media-rules.types';
import { type ActiveWork, type Rendition, type ServiceState } from './types/media-service.types';

export type PreparationMachine = {
  current: () => Readonly<ServiceState>;
  canReceive: ({ offset }: { offset: number }) => boolean;
  beginUpload: () => void;
  completeUpload: ({ receivedBytes }: { receivedBytes: number }) => void;
  cancelUpload: () => void;
  canStart: ({ body }: { body: StartRequest }) => boolean;
  canTile: ({ body }: { body: TilesRequest }) => boolean;
  markRunning: () => number;
  attachWork: ({ work }: { work: ActiveWork }) => void;
  isStale: ({ generation }: { generation: number }) => boolean;
  completePreparation: ({
    generation,
    renditions,
    note,
    pageBatch,
  }: {
    generation: number;
    renditions: Rendition[];
    note: string | null;
    pageBatch: PageBatch | null;
  }) => void;
  completeTiling: ({ generation, renditions }: { generation: number; renditions: Rendition[] }) => void;
  failPreparation: ({ generation, reason }: { generation: number; reason: string }) => void;
  startWipe: () => ActiveWork | null;
  finishWipe: () => void;
};
