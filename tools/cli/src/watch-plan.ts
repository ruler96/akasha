import { basename } from 'node:path';
import { MediaType } from '@akasha/core';
import { WATCH_INTAKE_MODEL } from './constants';
import type { IdentifiedFile } from './watch-changes';

export const WATCH_REFERENCE_PREFIX = 'watch:';

export type WatchPlanLine = {
  externalReference: string;
  box: string;
  title: string;
  text: string;
  originalDate: string;
  sourceType: MediaType;
  model: string;
  mediaPaths: { path: string; mime: string }[];
};

export function watchPlanLinesOf({ box, files }: { box: string; files: IdentifiedFile[] }): WatchPlanLine[] {
  return files.map((file) => {
    const name = basename(file.path);
    return {
      externalReference: `${WATCH_REFERENCE_PREFIX}${file.sha256}`,
      box,
      title: name,
      text: `${name} ${file.sha256}`,
      originalDate: file.modifiedDate,
      sourceType: MediaType.Note,
      model: WATCH_INTAKE_MODEL,
      mediaPaths: [{ path: file.path, mime: file.mime }],
    };
  });
}
