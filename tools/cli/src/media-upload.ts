import { UPLOAD_MEDIA_PHASE } from './constants';
import { saveState, withMultipart, multipartOf, type ImportState } from './import-state';
import { DEFAULT_MEDIA_LIMITS, uploadMedia, type MediaFile, type MediaLimits, type MultipartProgress } from './media-client';
import type { Fetcher } from './protocol-client';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';

export function uploadFiles({
  session,
  fetcher,
  files,
  state,
  statePath,
  limits = DEFAULT_MEDIA_LIMITS,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  files: MediaFile[];
  state: ImportState;
  statePath: string;
  limits?: MediaLimits;
  progress: ProgressReporter;
}): Promise<ImportState> {
  return files.reduce<Promise<ImportState>>(async (previous, file, index) => {
    const holder = { state: await previous };
    const { sha256 } = file;
    const checkpoint = async (progress: MultipartProgress | null): Promise<void> => {
      holder.state = withMultipart({ state: holder.state, sha256, progress });
      await saveState({ path: statePath, state: holder.state });
    };
    await uploadMedia({ session, fetcher, file, limits, resume: multipartOf({ state: holder.state, sha256 }), checkpoint });
    const next = {
      ...withMultipart({ state: holder.state, sha256, progress: null }),
      uploadedMedia: [...holder.state.uploadedMedia, sha256],
    };
    await saveState({ path: statePath, state: next });
    progress.update({ phase: UPLOAD_MEDIA_PHASE, unit: ProgressUnit.Files, done: index + 1, total: files.length, alreadyDone: 0 });
    return next;
  }, Promise.resolve(state));
}
