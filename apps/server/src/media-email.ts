import {
  ExtractionOutcome,
  MediaKind,
  decodeTextOf,
  parseEmailOf,
  TEXT_LINE_BREAK,
  type DueMediaJob,
  type EmailPart,
  type ExtractedText,
  type MediaTextExtractor,
  type ParsedEmail,
  type WriteOperation,
} from '@akasha/core';
import { linkAttachmentOperationsOf } from './media-attachments';
import {
  MEDIA_EMAIL_BLOCK_SEPARATOR,
  MEDIA_EMAIL_HEADER_LABELS,
  MEDIA_EMAIL_HTML_BODY_NAME,
  MEDIA_EMAIL_TEXT_MIME,
  MEDIA_HTML_MIMES,
} from './constants';
import type { RoleContext } from './context';
import type { WriteMedia } from './media-preparation-runner';
import { bytesSha256Hex } from './sha256-hex';

function headerLinesOf({ email }: { email: ParsedEmail }): string[] {
  return MEDIA_EMAIL_HEADER_LABELS.flatMap(([name, label]) => {
    const value = email.headers[name];
    if (value === undefined) return [];
    return [`${label}: ${value}`];
  });
}

async function htmlPartTextOf({ part, htmlExtractor }: { part: EmailPart; htmlExtractor: MediaTextExtractor }): Promise<string> {
  const extracted = await htmlExtractor.extract({
    bytes: part.bytes,
    mime: part.mime,
    kind: MediaKind.Document,
    name: MEDIA_EMAIL_HTML_BODY_NAME,
  });
  if (extracted.outcome === ExtractionOutcome.NoText) return '';
  return extracted.text;
}

async function bodyTextOf({ email, htmlExtractor }: { email: ParsedEmail; htmlExtractor: MediaTextExtractor }): Promise<string> {
  const bodyParts = email.parts.filter((part) => part.isAttachment === false);
  const plainParts = bodyParts.filter((part) => part.mime === MEDIA_EMAIL_TEXT_MIME);
  if (plainParts.length > 0)
    return plainParts.map((part) => decodeTextOf({ bytes: new Uint8Array(part.bytes), charset: part.charset })).join(TEXT_LINE_BREAK);
  const htmlParts = bodyParts.filter((part) => MEDIA_HTML_MIMES.includes(part.mime));
  const htmlTexts = await Promise.all(htmlParts.map((part) => htmlPartTextOf({ part, htmlExtractor })));
  return htmlTexts.join(TEXT_LINE_BREAK);
}

export async function emailExtractionOf({
  email,
  htmlExtractor,
}: {
  email: ParsedEmail;
  htmlExtractor: MediaTextExtractor;
}): Promise<ExtractedText> {
  const text = [headerLinesOf({ email }).join(TEXT_LINE_BREAK), await bodyTextOf({ email, htmlExtractor })]
    .filter((section) => section.trim().length > 0)
    .join(MEDIA_EMAIL_BLOCK_SEPARATOR);
  if (text.length === 0) return { outcome: ExtractionOutcome.NoText };
  return { outcome: ExtractionOutcome.Text, text };
}

export type EmailAttachmentRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'mediaPreparationRepository' | 'unitOfWork'
>;

export async function linkEmailAttachmentsOf({
  repositories,
  job,
  parts,
  writeMedia,
  at,
}: {
  repositories: EmailAttachmentRepositories;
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
  const { intakeRepository, mediaPreparationRepository, unitOfWork } = repositories;
  const registrations: WriteOperation[] = attachments.flatMap(({ sha256, mime, size }) => [
    intakeRepository.registerMediaOperation({ sha256, mime, size, at }),
    mediaPreparationRepository.renditionOperation({ originalSha256: job.sha256, renditionSha256: sha256 }),
  ]);
  const links = await linkAttachmentOperationsOf({ repositories, original: job, attachments, at });
  await unitOfWork.commit({ operations: [...registrations, ...links] });
}
