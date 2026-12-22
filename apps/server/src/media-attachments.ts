import {
  linkedMediaOfSourceStatement,
  linkMediaStatements,
  sourcesLinkingMediaStatement,
  type DueMediaJob,
  type LinkableMedia,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';

export async function linkAttachmentStatementsOf({
  database,
  original,
  attachments,
  at,
}: {
  database: SqlDatabase;
  original: DueMediaJob;
  attachments: LinkableMedia[];
  at: string;
}): Promise<SqlStatement[]> {
  const sources = await database.all<{ sourceId: string }>(sourcesLinkingMediaStatement({ sha256: original.sha256 }));
  const linkPlans = await Promise.all(
    sources.map(async ({ sourceId }) => {
      const linked = (await database.all<{ sha256: string }>(linkedMediaOfSourceStatement({ sourceId }))).map((row) => row.sha256);
      return linkMediaStatements({ sourceId, media: attachments.filter((media) => !linked.includes(media.sha256)), at });
    }),
  );
  return linkPlans.flat();
}
