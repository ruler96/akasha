import { DEFAULT_LOCALE, outputTemplateOf, type OutputTextKey } from '@akasha/core';

export type FailureValues = Record<string, string | number>;

export class CommandFailure extends Error {
  readonly key: OutputTextKey;
  readonly values: FailureValues;

  constructor({ key, values, cause }: { key: OutputTextKey; values: FailureValues; cause?: unknown }) {
    super(outputTemplateOf({ key, locale: DEFAULT_LOCALE, values }).text, { cause });
    this.key = key;
    this.values = values;
  }

  textOf({ locale }: { locale: string }): string {
    return outputTemplateOf({ key: this.key, locale, values: this.values }).text;
  }
}

export function errorTextOf({ error, locale }: { error: unknown; locale: string }): string {
  if (error instanceof CommandFailure) return error.textOf({ locale });
  if (error instanceof Error) return error.message;
  return String(error);
}
