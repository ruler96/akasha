import { HTTP_NOT_FOUND_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE, MILLISECONDS_PER_SECOND } from './constants';
import { MediaUploadGoneError } from './media-transfer-port';
import type { MediaTransferPolicy } from './types/media-transfer-policy.types';
import type { TransferTimeoutPolicy } from './types/retry-ports.types';

const UPLOAD_GONE_STATUSES: number[] = [HTTP_NOT_FOUND_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE];

export function mediaTransferPolicyOf({ transferTimeout }: { transferTimeout: TransferTimeoutPolicy }): MediaTransferPolicy {
  return {
    timeoutMillisecondsOf: ({ bytes }) =>
      transferTimeout.baseMilliseconds + Math.floor((bytes * MILLISECONDS_PER_SECOND) / transferTimeout.floorBytesPerSecond),
    refusalOf: ({ status }) => (UPLOAD_GONE_STATUSES.includes(status) ? new MediaUploadGoneError() : null),
  };
}
