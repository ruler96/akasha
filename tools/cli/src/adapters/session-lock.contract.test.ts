import { isMissingFile, systemClock, type SessionLock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createLockWorkspace, createSerialLock } from '../../test/fakes/fake-session-lock';
import { fakeRandom } from '../../test/fakes/fake-random';
import { createFileLock } from './session-lock-adapter';
import { nodePauseOf, nodeRepeatOf } from './node-adapters';

const TURN_MILLISECONDS = 10;

function turn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, TURN_MILLISECONDS));
}

function gateOf(): { wait: Promise<void>; open: () => void } {
  let resolveWait: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    resolveWait = resolve;
  });
  return { wait, open: () => resolveWait() };
}

async function createFileLockOnWorkspace(): Promise<SessionLock> {
  const { fileSystem, path } = await createLockWorkspace();
  return createFileLock({
    isMissingFile,
    pause: nodePauseOf(),
    repeat: nodeRepeatOf(),
    path,
    fileSystem,
    clock: systemClock.now,
    random: fakeRandom,
  });
}

function describeLockContract({ name, createLock }: { name: string; createLock: () => Promise<SessionLock> }): void {
  describe(`${name} honours the SessionLock contract`, () => {
    it('returns the result of its work', async () => {
      const lock = await createLock();
      expect(await lock.run(async () => 'done')).toBe('done');
    });

    it('runs one work at a time: a second run starts only after the first finishes', async () => {
      const lock = await createLock();
      const events: string[] = [];
      const gate = gateOf();
      const first = lock.run(async () => {
        events.push('first-start');
        await gate.wait;
        events.push('first-end');
      });
      const second = lock.run(async () => {
        events.push('second-start');
      });
      await turn();
      expect(events).toEqual(['first-start']);
      gate.open();
      await Promise.all([first, second]);
      expect(events).toEqual(['first-start', 'first-end', 'second-start']);
    });

    it('starts a second run after the first throws, and the second sees what the first wrote', async () => {
      const lock = await createLock();
      let stored = 'before';
      const first = lock.run(async () => {
        stored = 'written-by-first';
        throw new Error('first failed');
      });
      const second = lock.run(async () => stored);
      await expect(first).rejects.toThrow('first failed');
      await expect(second).resolves.toBe('written-by-first');
    });
  });
}

describeLockContract({ name: 'the file lock', createLock: createFileLockOnWorkspace });
describeLockContract({ name: 'the serialized fake', createLock: async () => createSerialLock() });
