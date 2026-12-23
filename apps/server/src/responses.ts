import type { OutputText, Random } from '@akasha/core';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { NONCE_BYTES } from './constants';
import { ContentType, HttpHeader, HttpStatus } from './enums';
import { PAGE_STYLE } from './page-style';

const NO_STORE = 'no-store';
const NO_SNIFF = 'nosniff';
const NO_REFERRER = 'no-referrer';

function baseHeaders({ contentType }: { contentType: ContentType }): Record<string, string> {
  return {
    [HttpHeader.ContentType]: contentType,
    [HttpHeader.CacheControl]: NO_STORE,
    [HttpHeader.ContentTypeOptions]: NO_SNIFF,
    [HttpHeader.ReferrerPolicy]: NO_REFERRER,
  };
}

function contentSecurityPolicy({ nonce }: { nonce: string }): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join('; ');
}

export function escapeHtml({ text }: { text: string }): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function pageResponse({
  title,
  body,
  script,
  status,
  random,
}: {
  title: OutputText;
  body: string;
  script: string;
  status: HttpStatus;
  random: Random;
}): Response {
  const nonce = isoBase64URL.fromBuffer(random.bytes({ length: NONCE_BYTES }));
  const fallbackAttribute = title.reason === null ? '' : ` data-text-fallback="${title.reason}"`;
  const html = `<!doctype html>
<html lang="${escapeHtml({ text: title.usedLocale })}"${fallbackAttribute}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml({ text: title.text })}</title>
<style nonce="${nonce}">${PAGE_STYLE}</style>
</head>
<body>
<main>
${body}
</main>
<script nonce="${nonce}">${script}</script>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { ...baseHeaders({ contentType: ContentType.Html }), [HttpHeader.ContentSecurityPolicy]: contentSecurityPolicy({ nonce }) },
  });
}

export function withHardenedHeaders({ response }: { response: Response }): Response {
  const hardened = new Response(response.body, response);
  hardened.headers.set(HttpHeader.ContentTypeOptions, NO_SNIFF);
  hardened.headers.set(HttpHeader.ReferrerPolicy, NO_REFERRER);
  return hardened;
}

export function jsonResponse({ body, status }: { body: unknown; status: HttpStatus }): Response {
  return new Response(JSON.stringify(body), { status, headers: baseHeaders({ contentType: ContentType.Json }) });
}

export function textResponse({ text, status }: { text: string; status: HttpStatus }): Response {
  return new Response(text, { status, headers: baseHeaders({ contentType: ContentType.Text }) });
}
