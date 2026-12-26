import { DEFAULT_LOCALE } from './locale';
import { OutputTextKey, outputTextOf } from './output-text';

export type HomeDirectory = { path: () => string | null };

export class HomeDirectoryMissingError extends Error {
  constructor() {
    super(outputTextOf({ key: OutputTextKey.NoHomeDirectory, locale: DEFAULT_LOCALE }).text);
  }
}

export function requiredHomeDirectoryOf({ homeDirectory }: { homeDirectory: HomeDirectory }): string {
  const path = homeDirectory.path();
  if (path === null) throw new HomeDirectoryMissingError();
  return path;
}
