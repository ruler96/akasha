import { AuthenticationExpiredError, HTTP_UNAUTHORIZED } from '@akasha/client';
import { DEFAULT_LOCALE, OutputTextKey, outputTemplateOf, outputTextOf, type UserLocale } from '@akasha/core';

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
  if (error instanceof AuthenticationExpiredError)
    return outputTemplateOf({ key: OutputTextKey.TokenRejected, locale, values: { status: HTTP_UNAUTHORIZED } }).text;
  if (error instanceof Error) return error.message;
  return String(error);
}

type FailureLocale = { locale: string; unavailableNote: string | null };

export async function failureOutputOf({
  error,
  userLocaleOf,
}: {
  error: unknown;
  userLocaleOf: () => Promise<UserLocale>;
}): Promise<string> {
  const failureLocale = await userLocaleOf().then(
    (userLocale): FailureLocale => ({ locale: userLocale.locale, unavailableNote: null }),
    (): FailureLocale => ({
      locale: DEFAULT_LOCALE,
      unavailableNote: outputTextOf({ key: OutputTextKey.OwnerLocaleUnavailable, locale: DEFAULT_LOCALE }).text,
    }),
  );
  const text = errorTextOf({ error, locale: failureLocale.locale });
  if (failureLocale.unavailableNote === null) return text;
  return `${text}\n${failureLocale.unavailableNote}`;
}
