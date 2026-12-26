import type { StartRequest, TilesRequest } from './types/media-rules.types';
import type { ServiceState } from './types/media-service.types';

export type MediaProtocol = {
  isReceivable({ state, offset }: { state: ServiceState; offset: number }): boolean;
  isStartable({ state, body }: { state: ServiceState; body: StartRequest }): boolean;
  isTilable({ state, body }: { state: ServiceState; body: TilesRequest }): boolean;
};
