import { MEDIA_PREPARATION_CLEANUP_FAILED_MESSAGE } from './constants';
import { PreparationCleanupKind } from './enums';
import { reasonOf } from './media-error-reason';
import type { MediaPreparationPort, PreparationInstance } from './media-preparation-port';
import type { PreparationCleanupOutcome } from './types/media-preparation-cleanup.types';

export function cleanUpPreparation({
  port,
  instance,
}: {
  port: MediaPreparationPort;
  instance: PreparationInstance;
}): Promise<PreparationCleanupOutcome> {
  return port.cleanup({ instance }).then(
    (): PreparationCleanupOutcome => ({ kind: PreparationCleanupKind.Cleaned }),
    (error: unknown): PreparationCleanupOutcome => {
      const reason = reasonOf({ error });
      console.error(MEDIA_PREPARATION_CLEANUP_FAILED_MESSAGE, instance.sha256, reason);
      return { kind: PreparationCleanupKind.Failed, reason };
    },
  );
}
