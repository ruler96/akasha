import { type FileSystem, FILE_MODE } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, loadState, saveState } from './import-state';
import type { SessionLock } from '@akasha/core';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';

const STATE_PATH = '/state/state.json';

describe('saveState', () => {
  it('writes the import state while holding the session lock', async () => {
    const fileSystem = createFakeFileSystem({ clock: systemClock.now });
    await fileSystem.makeDirectory({ path: '/state', mode: null });
    const modeRequests: Parameters<FileSystem['setMode']>[0][] = [];
    const recordingFileSystem: FileSystem = {
      ...fileSystem,
      setMode: async (request) => {
        modeRequests.push(request);
        return fileSystem.setMode(request);
      },
    };
    const events: string[] = [];
    const lock: SessionLock = {
      run: async (work) => {
        events.push('lock');
        const result = await work({ waitedMilliseconds: 0, isTakenOver: false });
        events.push('unlock');
        return result;
      },
    };
    await saveState({ lock, path: STATE_PATH, state: { ...EMPTY_STATE, completed: ['one'] }, fileSystem: recordingFileSystem });
    expect(events).toEqual(['lock', 'unlock']);
    expect(modeRequests).toEqual([{ path: `${STATE_PATH}.tmp`, mode: FILE_MODE }]);
    expect(await loadState({ path: STATE_PATH, fileSystem })).toEqual({ ...EMPTY_STATE, completed: ['one'] });
  });
});
