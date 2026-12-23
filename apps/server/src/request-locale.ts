import { localeOfAcceptLanguage } from '@akasha/core';
import { HttpHeader } from './enums';

export function requestLocaleOf({ request }: { request: Request }): string {
  return localeOfAcceptLanguage({ acceptLanguage: request.headers.get(HttpHeader.AcceptLanguage) }).locale;
}
