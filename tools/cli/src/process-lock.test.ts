import { systemClock } from '@akasha/core';
import { homedir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { environmentLockOf } from './session';
import { createProcessLock } from '../test/adapters/session-lock';
import { fakeRandom } from '../test/fakes/fake-random';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';

vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>();
  return { ...original, homedir: vi.fn(original.homedir) };
});

const TOKEN_ENVIRONMENT = fakeEnvironmentOf({ values: { AKASHA_URL: 'https://akasha.example', AKASHA_TOKEN: 'token-for-tests' } });

describe('environmentLockOf', () => {
  it('runs the work without touching the home directory when the token comes from the environment', async () => {
    vi.mocked(homedir).mockImplementationOnce(() => {
      throw new Error('uv_os_homedir ENOENT');
    });
    const processLock = createProcessLock({
      clock: systemClock.now,
      random: fakeRandom,
      fileSystem: createFakeFileSystem({ clock: systemClock.now }),
      homeDirectory: { path: () => null },
    });
    await expect(environmentLockOf({ environment: TOKEN_ENVIRONMENT, processLock }).run(async () => 'written')).resolves.toBe('written');
    expect(vi.mocked(homedir)).not.toHaveBeenCalled();
  });
});
