import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_PREPARATION_CLEANUP_FAILED_MESSAGE } from '../src/constants';
import { PreparationCleanupKind } from '../src/enums';
import { cleanUpPreparation } from '../src/media-preparation-cleanup';
import type { MediaPreparationPort } from '../src/media-preparation-port';

const INSTANCE = { ownerId: 'owner-one', sha256: 'd'.repeat(64) };
const GONE_MESSAGE = 'container gone';

function portCleaning({ cleanup }: { cleanup: MediaPreparationPort['cleanup'] }): MediaPreparationPort {
  return { cleanup } as MediaPreparationPort;
}

describe('cleaning up a preparation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports a cleaned instance and records nothing', async () => {
    const record = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const outcome = await cleanUpPreparation({ port: portCleaning({ cleanup: async () => undefined }), instance: INSTANCE });
    expect(outcome).toEqual({ kind: PreparationCleanupKind.Cleaned });
    expect(record).not.toHaveBeenCalled();
  });

  it('reports a failed cleanup with its reason and records it', async () => {
    const record = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const outcome = await cleanUpPreparation({
      port: portCleaning({
        cleanup: async () => {
          throw new Error(GONE_MESSAGE);
        },
      }),
      instance: INSTANCE,
    });
    expect(outcome).toEqual({ kind: PreparationCleanupKind.Failed, reason: GONE_MESSAGE });
    expect(record).toHaveBeenCalledWith(MEDIA_PREPARATION_CLEANUP_FAILED_MESSAGE, INSTANCE.sha256, GONE_MESSAGE);
  });
});
