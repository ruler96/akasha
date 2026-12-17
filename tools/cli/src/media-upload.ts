import { saveState, withMultipart, multipartOf, type ImportState } from './import-state';
import { DEFAULT_MEDIA_LIMITS, uploadMedia, type MediaFile, type MediaLimits, type MultipartProgress } from './media-client';
import type { Fetcher } from './protocol-client';
import type { Session } from './session';

export function uploadFiles({
  session,
  fetcher,
  files,
  state,
  statePath,
  limits = DEFAULT_MEDIA_LIMITS,
}: {
  session: Session;
  fetcher: Fetcher;
  files: MediaFile[];
  state: ImportState;
  statePath: string;
  limits?: MediaLimits;
}): Promise<ImportState> {
  return files.reduce<Promise<ImportState>>(async (previous, file) => {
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
    return next;
  }, Promise.resolve(state));
}
