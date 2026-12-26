import { describe, expect, it } from 'vitest';
import { HTTP_NOT_FOUND_STATUS_CODE, HTTP_SERVER_ERROR_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE } from './constants';
import { MediaUploadGoneError } from './media-transfer-port';
import { mediaTransferPolicyOf } from './media-transfer-policy';

const POLICY = mediaTransferPolicyOf({ transferTimeout: { baseMilliseconds: 1000, floorBytesPerSecond: 10 } });

describe('mediaTransferPolicyOf', () => {
  it('adds the time the floor speed needs for the bytes to the base timeout', () => {
    expect(POLICY.timeoutMillisecondsOf({ bytes: 50 })).toBe(1000 + 5000);
    expect(POLICY.timeoutMillisecondsOf({ bytes: 0 })).toBe(1000);
  });

  it.each([HTTP_NOT_FOUND_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE])('refuses status %s as a gone upload', (status) => {
    expect(POLICY.refusalOf({ status })).toBeInstanceOf(MediaUploadGoneError);
  });

  it('does not refuse any other status', () => {
    expect(POLICY.refusalOf({ status: HTTP_SERVER_ERROR_STATUS_CODE })).toBeNull();
  });
});
