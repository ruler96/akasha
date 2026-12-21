import {
  linkedMediaOfSourceStatement,
  linkMediaStatements,
  mediaJobStatusStatement,
  MediaJobStatus,
  renderedMediaJobStatement,
  type LinkableMedia,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';

export type RenditionPlan = { statements: SqlStatement[]; isChanged: boolean };

async function unlinkedMediaOf({
  database,
  sourceId,
  original,
  renditions,
}: {
  database: SqlDatabase;
  sourceId: string;
  original: LinkableMedia;
  renditions: LinkableMedia[];
}): Promise<LinkableMedia[]> {
  const linked = (await database.all<{ sha256: string }>(linkedMediaOfSourceStatement({ sourceId }))).map((row) => row.sha256);
  return [original, ...renditions].filter((media) => !linked.includes(media.sha256));
}

export async function batchLinkStatementsOf({
  database,
  sourceId,
  original,
  renditions,
  at,
}: {
  database: SqlDatabase;
  sourceId: string;
  original: LinkableMedia;
  renditions: LinkableMedia[];
  at: string;
}): Promise<SqlStatement[]> {
  const unlinked = await unlinkedMediaOf({ database, sourceId, original, renditions });
  return linkMediaStatements({ sourceId, media: unlinked, at });
}

export async function renditionPlanOf({
  database,
  sourceId,
  original,
  renditions,
  at,
  note,
}: {
  database: SqlDatabase;
  sourceId: string;
  original: LinkableMedia;
  renditions: LinkableMedia[];
  at: string;
  note: string | null;
}): Promise<RenditionPlan> {
  const unlinked = await unlinkedMediaOf({ database, sourceId, original, renditions });
  const [job] = await database.all<{ status: MediaJobStatus }>(mediaJobStatusStatement({ sourceId, sha256: original.sha256 }));
  const isRendered = job !== undefined && job.status === MediaJobStatus.Rendered;
  const isNoteUnchanged = isRendered && note === null;
  const renderedStatements = isNoteUnchanged ? [] : [renderedMediaJobStatement({ sourceId, sha256: original.sha256, at, note })];
  return {
    statements: [...linkMediaStatements({ sourceId, media: unlinked, at }), ...renderedStatements],
    isChanged: unlinked.length > 0 || !isRendered || note !== null,
  };
}
