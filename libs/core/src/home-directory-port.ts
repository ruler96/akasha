import { DEFAULT_LOCALE } from './locale';
import { OutputTextKey, outputTextOf } from './output-text';

export type RequiredHomeDirectory = () => string;

export class HomeDirectoryMissingError extends Error {
  constructor() {
    super(outputTextOf({ key: OutputTextKey.NoHomeDirectory, locale: DEFAULT_LOCALE }).text);
  }
}
