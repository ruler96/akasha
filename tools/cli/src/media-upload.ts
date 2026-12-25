import { type Fetcher } from '@akasha/client';
import type { FileSystem } from '@akasha/core';
import { UPLOAD_MEDIA_PHASE } from './constants';
import { saveState, withMultipart, multipartOf, type ImportState } from './import-state';
import { DEFAULT_MEDIA_LIMITS, uploadMedia, type MediaLimits, type MultipartProgress } from './media-client';
import type { MediaFile } from './media-file';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';
import type { SessionLock } from './session-lock';

export function uploadFiles({
  session,
  fetcher,
  files,
  state,
  statePath,
  limits = DEFAULT_MEDIA_LIMITS,
  progress,
  lock,
  fileSystem,
}: {
  session: Session;
  fetcher: Fetcher;
  files: MediaFile[];
  state: ImportState;
  statePath: string;
  lock: SessionLock;
  limits?: MediaLimits;
  progress: ProgressReporter;
  fileSystem: FileSystem;
}): Promise<ImportState> {
  return files.reduce<Promise<ImportState>>(async (previous, file, index) => {
    const holder = { state: await previous };
    const { sha256 } = file;
    const checkpoint = async (progress: MultipartProgress | null): Promise<void> => {
      holder.state = withMultipart({ state: holder.state, sha256, progress });
      await saveState({ lock, path: statePath, state: holder.state, fileSystem });
    };
    await uploadMedia({ session, fetcher, file, limits, resume: multipartOf({ state: holder.state, sha256 }), checkpoint, fileSystem });
    const next = {
      ...withMultipart({ state: holder.state, sha256, progress: null }),
      uploadedMedia: [...holder.state.uploadedMedia, sha256],
    };
    await saveState({ lock, path: statePath, state: next, fileSystem });
    progress.update({ phase: UPLOAD_MEDIA_PHASE, unit: ProgressUnit.Files, done: index + 1, total: files.length, alreadyDone: 0 });
    return next;
  }, Promise.resolve(state));
}
