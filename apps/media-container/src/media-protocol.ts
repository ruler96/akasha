import { PreparationStatus } from './constants';
import type { StartRequest, TilesRequest } from './types/media-rules.types';
import type { ServiceState } from './types/media-service.types';

import type { MediaProtocol } from './media-protocol-port';

export function mediaProtocolOf(): MediaProtocol {
  return { isReceivable: isReceivableOf, isStartable: isStartableOf, isTilable: isTilableOf };
}

export function isReceivableOf({ state, offset }: { state: ServiceState; offset: number }): boolean {
  const isOffsetMatching = offset === state.receivedBytes;
  const isIdle = !state.isUploading && state.status === PreparationStatus.Idle;
  return isOffsetMatching && isIdle;
}

export function isStartableOf({ state, body }: { state: ServiceState; body: StartRequest }): boolean {
  const isNextBatch = state.pageBatch !== null && state.pageBatch.nextPage === body.fromPage;
  const isReadyStatus = state.status === PreparationStatus.Idle || (state.status === PreparationStatus.Done && isNextBatch);
  return isReadyStatus && !state.isUploading && body.size === state.receivedBytes;
}

export function isTilableOf({ state, body }: { state: ServiceState; body: TilesRequest }): boolean {
  return state.status === PreparationStatus.Idle && !state.isUploading && body.size === state.receivedBytes;
}
