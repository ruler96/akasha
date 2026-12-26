import { MEDIA_UPLOAD_REFUSED_ERROR_CODES } from './constants';

export function isRefusedUpload({ errorCode }: { errorCode: number | null }): boolean {
  return errorCode !== null && MEDIA_UPLOAD_REFUSED_ERROR_CODES.includes(errorCode);
}
