import {
  ExtractionOutcome,
  linkedMediaOfSourceStatement,
  linkMediaStatements,
  mediaRenditionStatement,
  parseEmailOf,
  registerMediaStatement,
  sourcesLinkingMediaStatement,
  TEXT_LINE_BREAK,
  type DueMediaJob,
  type EmailPart,
  type ExtractedText,
  type ParsedEmail,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';
import {
  MEDIA_EMAIL_BLOCK_SEPARATOR,
  MEDIA_EMAIL_HEADER_LABELS,
  MEDIA_EMAIL_TEXT_MIME,
  MEDIA_HTML_MIMES,
} from './constants';
import { htmlTextOf } from './html-text';
import type { WriteMedia } from './media-preparation-runner';
import { bytesSha256Hex } from './sha256-hex';

function textOf({ part }: { part: EmailPart }): string {
  return new TextDecoder(part.charset).decode(part.bytes);
}

function headerLinesOf({ email }: { email: ParsedEmail }): string[] {
  return MEDIA_EMAIL_HEADER_LABELS.flatMap(([name, label]) => {
    const value = email.headers[name];
    if (value === undefined) return [];
    return [`${label}: ${value}`];
  });
}

async function bodyTextOf({ email }: { email: ParsedEmail }): Promise<string> {
  const bodyParts = email.parts.filter((part) => part.isAttachment === false);
  const plainParts = bodyParts.filter((part) => part.mime === MEDIA_EMAIL_TEXT_MIME);
  if (plainParts.length > 0) return plainParts.map((part) => textOf({ part })).join(TEXT_LINE_BREAK);
  const htmlParts = bodyParts.filter((part) => MEDIA_HTML_MIMES.includes(part.mime));
  const htmlTexts = await Promise.all(htmlParts.map((part) => htmlTextOf({ bytes: part.bytes })));
  return htmlTexts.join(TEXT_LINE_BREAK);
}

export async function emailExtractionOf({ email }: { email: ParsedEmail }): Promise<ExtractedText> {
  const text = [headerLinesOf({ email }).join(TEXT_LINE_BREAK), await bodyTextOf({ email })]
    .filter((section) => section.trim().length > 0)
    .join(MEDIA_EMAIL_BLOCK_SEPARATOR);
  if (text.length === 0) return { outcome: ExtractionOutcome.NoText };
  return { outcome: ExtractionOutcome.Text, text };
}

export async function linkEmailAttachmentsOf({
  database,
  job,
  parts,
  writeMedia,
  at,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  parts: EmailPart[];
  writeMedia: WriteMedia;
  at: string;
}): Promise<void> {
  const attachments = await Promise.all(
    parts
      .filter((part) => part.isAttachment)
      .map(async (part) => {
        const sha256 = await bytesSha256Hex({ bytes: part.bytes });
        await writeMedia({ sha256, mime: part.mime, bytes: part.bytes });
        return { sha256, mime: part.mime, size: part.bytes.byteLength };
      }),
  );
  const sources = await database.all<{ sourceId: string }>(sourcesLinkingMediaStatement({ sha256: job.sha256 }));
  const linkPlans = await Promise.all(
    sources.map(async ({ sourceId }) => {
      const linked = (await database.all<{ sha256: string }>(linkedMediaOfSourceStatement({ sourceId }))).map((row) => row.sha256);
      return linkMediaStatements({ sourceId, media: attachments.filter((media) => !linked.includes(media.sha256)), at });
    }),
  );
  const registrations: SqlStatement[] = attachments.flatMap(({ sha256, mime, size }) => [
    registerMediaStatement({ sha256, mime, size, at }),
    mediaRenditionStatement({ originalSha256: job.sha256, renditionSha256: sha256 }),
  ]);
  await database.transaction([...registrations, ...linkPlans.flat()]);
}
