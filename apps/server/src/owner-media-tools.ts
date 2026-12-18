import {
  attentionMediaJobsStatement,
  auditStatement,
  AuditedTable,
  ATTACH_MEDIA_MAX_ATTACHMENTS,
  ATTACH_MEDIA_MAX_SHA256S,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  linkedSha256sStatement,
  linkMediaStatements,
  liveSourcesByReferenceStatement,
  mediaJobCountsStatement,
  MediaJobStatus,
  mediaSha256Schema,
  registeredMediaRowsStatement,
  Tool,
  type AttentionMediaJob,
  type LinkableMedia,
  type LiveSourceReference,
  type MediaJobCount,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { MEDIA_NOT_UPLOADED_REASON, MEDIA_SOURCE_AMBIGUOUS_REASON, MEDIA_SOURCE_NOT_FOUND_REASON } from './constants';
import type { RoleContext } from './context';
import { AttachmentOutcome } from './enums';
import { simpleResult } from './envelope';
import { nowInstant } from './time';

type AttachmentInput = { externalReference: string; sha256s: string[] };

type AttachmentResult = { externalReference: string; outcome: AttachmentOutcome; sourceId: string | null; reason: string | null };

const attachmentSchema = z.object({
  externalReference: z.string().min(1).max(200),
  sha256s: z.array(mediaSha256Schema).min(1).max(ATTACH_MEDIA_MAX_SHA256S),
});

function failureOf({
  externalReference,
  sourceId,
  reason,
}: {
  externalReference: string;
  sourceId: string | null;
  reason: string;
}): AttachmentResult {
  return { externalReference, outcome: AttachmentOutcome.Error, sourceId, reason };
}

function countOf({ counts, status }: { counts: MediaJobCount[]; status: MediaJobStatus }): number {
  const found = counts.find((count) => count.status === status);
  if (found === undefined) return 0;
  return found.count;
}

async function attachOne({ context, attachment }: { context: RoleContext; attachment: AttachmentInput }): Promise<AttachmentResult> {
  const { database, scope } = context;
  const { externalReference } = attachment;
  const sources = await database.all<LiveSourceReference>(liveSourcesByReferenceStatement({ externalReference }));
  const [source, ...otherSources] = sources;
  if (source === undefined) return failureOf({ externalReference, sourceId: null, reason: MEDIA_SOURCE_NOT_FOUND_REASON });
  if (otherSources.length > 0) return failureOf({ externalReference, sourceId: null, reason: MEDIA_SOURCE_AMBIGUOUS_REASON });
  const sha256s = [...new Set(attachment.sha256s)];
  const registered = await database.all<LinkableMedia>(registeredMediaRowsStatement({ sha256s }));
  if (registered.length !== sha256s.length)
    return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_NOT_UPLOADED_REASON });
  const alreadyLinked = (await database.all<{ sha256: string }>(linkedSha256sStatement({ sourceId: source.sourceId, sha256s }))).map(
    (row) => row.sha256,
  );
  const unlinked = registered.filter((media) => !alreadyLinked.includes(media.sha256));
  if (unlinked.length === 0) return { externalReference, outcome: AttachmentOutcome.Unchanged, sourceId: source.sourceId, reason: null };
  const at = nowInstant();
  await database.transaction([
    ...linkMediaStatements({ sourceId: source.sourceId, media: unlinked, at }),
    auditStatement({
      role: scope.role,
      action: Tool.AttachMedia,
      table: AuditedTable.Sources,
      target: source.sourceId,
      detail: `${unlinked.length} media linked`,
      domain: source.domain,
      sensitivity: source.sensitivity,
      boxId: source.boxId,
      at,
    }),
  ]);
  return { externalReference, outcome: AttachmentOutcome.Attached, sourceId: source.sourceId, reason: null };
}

export function registerOwnerMediaTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database } = context;

  server.registerTool(
    Tool.AttachMedia,
    {
      description:
        'Links uploaded media to the live source with each external reference, then extracts its text in the background so it becomes searchable. Idempotent. Owner only.',
      inputSchema: z.object({
        attachments: z.array(attachmentSchema).min(1).max(ATTACH_MEDIA_MAX_ATTACHMENTS),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ attachments }) => {
      const results = await attachments.reduce<Promise<AttachmentResult[]>>(
        async (previous, attachment) => [...(await previous), await attachOne({ context, attachment })],
        Promise.resolve([]),
      );
      if (results.some((result) => result.outcome === AttachmentOutcome.Attached)) await context.scheduleMediaExtraction();
      return simpleResult({ content: { results } });
    },
  );

  server.registerTool(
    Tool.ExtractionStatus,
    {
      description:
        'Counts media extraction jobs by status and lists the failed and too large ones with their reason, so they can be acted on. Owner only.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const counts = await database.all<MediaJobCount>(mediaJobCountsStatement());
      const attention = await database.all<AttentionMediaJob>(
        attentionMediaJobsStatement({ statuses: [MediaJobStatus.Failed, MediaJobStatus.TooLarge] }),
      );
      const countByStatus = Object.fromEntries(Object.values(MediaJobStatus).map((status) => [status, countOf({ counts, status })]));
      return simpleResult({ content: { counts: countByStatus, items: attention } });
    },
  );
}
