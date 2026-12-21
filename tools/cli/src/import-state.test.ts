import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, loadState, saveState } from './import-state';
import type { SessionLock } from './session-lock';

describe('saveState', () => {
  it('writes the import state while holding the session lock', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'akasha-state-')), 'state.json');
    const events: string[] = [];
    const lock: SessionLock = {
      run: async (work) => {
        events.push('lock');
        const result = await work({ waitedMilliseconds: 0, isTakenOver: false });
        events.push('unlock');
        return result;
      },
    };
    await saveState({ lock, path, state: { ...EMPTY_STATE, completed: ['one'] } });
    expect(events).toEqual(['lock', 'unlock']);
    expect(await loadState({ path })).toEqual({ ...EMPTY_STATE, completed: ['one'] });
  });
});
