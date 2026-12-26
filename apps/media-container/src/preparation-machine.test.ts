import { describe, expect, it } from 'vitest';
import { PreparationStatus } from './constants';
import type { StartRequest } from './types/media-rules.types';
import { createPreparationMachine } from './preparation-machine';

const startBodyOf = ({ size, fromPage }: { size: number; fromPage: number }): StartRequest => ({
  mime: 'application/pdf',
  size,
  extractText: false,
  fromPage,
});

const RENDITION = { name: 'page-1.png', mime: 'image/png', size: 10, path: '/work/renditions/page-1.png' };

describe('preparation machine', () => {
  it('accepts input only at the received offset while idle and not uploading', () => {
    const machine = createPreparationMachine();
    expect(machine.canReceive({ offset: 0 })).toBe(true);
    expect(machine.canReceive({ offset: 5 })).toBe(false);
    machine.beginUpload();
    expect(machine.canReceive({ offset: 0 })).toBe(false);
  });

  it('records the received size and frees the upload lock', () => {
    const machine = createPreparationMachine();
    machine.beginUpload();
    machine.completeUpload({ receivedBytes: 7 });
    expect(machine.current()).toMatchObject({ receivedBytes: 7, isUploading: false });
    machine.beginUpload();
    machine.cancelUpload();
    expect(machine.current().isUploading).toBe(false);
  });

  it('starts from idle, and continues a batch only from the cursor the last one left', () => {
    const machine = createPreparationMachine();
    machine.completeUpload({ receivedBytes: 4 });
    expect(machine.canStart({ body: startBodyOf({ size: 4, fromPage: 1 }) })).toBe(true);
    expect(machine.canStart({ body: startBodyOf({ size: 3, fromPage: 1 }) })).toBe(false);
    machine.markRunning();
    machine.completePreparation({
      generation: machine.current().generation,
      renditions: [RENDITION],
      note: null,
      pageBatch: { nextPage: 3, pageTotal: 9 },
    });
    expect(machine.canStart({ body: startBodyOf({ size: 4, fromPage: 3 }) })).toBe(true);
    expect(machine.canStart({ body: startBodyOf({ size: 4, fromPage: 2 }) })).toBe(false);
  });

  it('refuses to start while running', () => {
    const machine = createPreparationMachine();
    machine.markRunning();
    expect(machine.canStart({ body: startBodyOf({ size: 0, fromPage: 1 }) })).toBe(false);
  });

  it('keeps the result of a preparation that is still current', () => {
    const machine = createPreparationMachine();
    const generation = machine.markRunning();
    machine.completePreparation({ generation, renditions: [RENDITION], note: 'note', pageBatch: null });
    expect(machine.current()).toMatchObject({ status: PreparationStatus.Done, renditions: [RENDITION], note: 'note' });
  });

  it('ignores a preparation result from a generation a wipe has replaced', () => {
    const machine = createPreparationMachine();
    const generation = machine.markRunning();
    machine.startWipe();
    machine.finishWipe();
    machine.completePreparation({ generation, renditions: [RENDITION], note: 'note', pageBatch: null });
    expect(machine.current()).toMatchObject({ status: PreparationStatus.Idle, renditions: [], note: null });
  });

  it('records the reason of a failure of the current generation only', () => {
    const machine = createPreparationMachine();
    const generation = machine.markRunning();
    machine.failPreparation({ generation: generation + 1, reason: 'stale' });
    expect(machine.current().status).toBe(PreparationStatus.Running);
    machine.failPreparation({ generation, reason: 'broken pdf' });
    expect(machine.current()).toMatchObject({ status: PreparationStatus.Failed, reason: 'broken pdf' });
  });

  it('tells a tiling from an earlier generation that it is stale, and keeps the current one', () => {
    const machine = createPreparationMachine();
    const generation = machine.markRunning();
    expect(machine.isStale({ generation })).toBe(false);
    machine.startWipe();
    expect(machine.isStale({ generation })).toBe(true);
  });

  it('hands back the running work to abort on a wipe, then resets everything to idle', () => {
    const machine = createPreparationMachine();
    machine.completeUpload({ receivedBytes: 4 });
    machine.markRunning();
    const work = { controller: new AbortController(), settled: Promise.resolve() };
    machine.attachWork({ work });
    expect(machine.startWipe()).toBe(work);
    machine.finishWipe();
    expect(machine.current()).toMatchObject({
      status: PreparationStatus.Idle,
      reason: null,
      receivedBytes: 0,
      renditions: [],
      note: null,
      pageBatch: null,
    });
  });
});
