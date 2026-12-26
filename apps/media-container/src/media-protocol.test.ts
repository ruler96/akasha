import { describe, expect, it } from 'vitest';
import { PreparationStatus } from './constants';
import { isReceivableOf, isStartableOf, isTilableOf } from './media-protocol';
import type { ServiceState } from './types/media-service.types';

const IDLE_STATE: ServiceState = {
  status: PreparationStatus.Idle,
  reason: null,
  receivedBytes: 10,
  isUploading: false,
  generation: 0,
  renditions: [],
  note: null,
  pageBatch: null,
  work: null,
};
const VALID_START = { mime: 'application/pdf', size: 10, extractText: false, fromPage: 1 };
const VALID_TILES = { mime: 'image/png', size: 10, bandCount: 2 };

describe('isReceivableOf', () => {
  it('accepts input at the received offset while idle', () => {
    expect(isReceivableOf({ state: IDLE_STATE, offset: 10 })).toBe(true);
  });

  it('refuses an offset that is not the received size', () => {
    expect(isReceivableOf({ state: IDLE_STATE, offset: 9 })).toBe(false);
  });

  it('refuses input while an upload is running or preparation has started', () => {
    expect(isReceivableOf({ state: { ...IDLE_STATE, isUploading: true }, offset: 10 })).toBe(false);
    expect(isReceivableOf({ state: { ...IDLE_STATE, status: PreparationStatus.Running }, offset: 10 })).toBe(false);
  });
});

describe('isStartableOf', () => {
  it('accepts a start at the received size while idle', () => {
    expect(isStartableOf({ state: IDLE_STATE, body: VALID_START })).toBe(true);
  });

  it('refuses a start whose size is not the received size', () => {
    expect(isStartableOf({ state: IDLE_STATE, body: { ...VALID_START, size: 9 } })).toBe(false);
  });

  it('refuses a start while an upload runs', () => {
    expect(isStartableOf({ state: { ...IDLE_STATE, isUploading: true }, body: VALID_START })).toBe(false);
  });

  it('accepts the next page batch only after a finished batch', () => {
    const done = { ...IDLE_STATE, status: PreparationStatus.Done, pageBatch: { nextPage: 4, pageTotal: 9 } };
    expect(isStartableOf({ state: done, body: { ...VALID_START, fromPage: 4 } })).toBe(true);
    expect(isStartableOf({ state: done, body: { ...VALID_START, fromPage: 5 } })).toBe(false);
  });

  it('refuses a start while a batch is still running', () => {
    const running = { ...IDLE_STATE, status: PreparationStatus.Running, pageBatch: { nextPage: 4, pageTotal: 9 } };
    expect(isStartableOf({ state: running, body: { ...VALID_START, fromPage: 4 } })).toBe(false);
  });
});

describe('isTilableOf', () => {
  it('accepts tiles at the received size while idle', () => {
    expect(isTilableOf({ state: IDLE_STATE, body: VALID_TILES })).toBe(true);
  });

  it('refuses tiles whose size is not the received size, or while uploading or running', () => {
    expect(isTilableOf({ state: IDLE_STATE, body: { ...VALID_TILES, size: 9 } })).toBe(false);
    expect(isTilableOf({ state: { ...IDLE_STATE, isUploading: true }, body: VALID_TILES })).toBe(false);
    expect(isTilableOf({ state: { ...IDLE_STATE, status: PreparationStatus.Running }, body: VALID_TILES })).toBe(false);
  });
});
