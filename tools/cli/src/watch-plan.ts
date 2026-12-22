import { basename } from 'node:path';
import type { WatchedFile } from './watch-changes';

export const WATCH_REFERENCE_PREFIX = 'watch:';

export type WatchPlanLine = {
  externalReference: string;
  box: string;
  title: string;
  text: string;
  mediaPaths: { path: string; mime: string }[];
};

export function watchPlanLinesOf({ box, files }: { box: string; files: WatchedFile[] }): WatchPlanLine[] {
  return files.map((file) => {
    const name = basename(file.path);
    return {
      externalReference: `${WATCH_REFERENCE_PREFIX}${file.sha256}`,
      box,
      title: name,
      text: `${name} ${file.sha256}`,
      mediaPaths: [{ path: file.path, mime: file.mime }],
    };
  });
}
