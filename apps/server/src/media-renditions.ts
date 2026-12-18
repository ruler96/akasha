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

export async function renditionPlanOf({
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
}): Promise<RenditionPlan> {
  const linked = (await database.all<{ sha256: string }>(linkedMediaOfSourceStatement({ sourceId }))).map((row) => row.sha256);
  const unlinked = [original, ...renditions].filter((media) => !linked.includes(media.sha256));
  const [job] = await database.all<{ status: MediaJobStatus }>(mediaJobStatusStatement({ sourceId, sha256: original.sha256 }));
  const isRendered = job !== undefined && job.status === MediaJobStatus.Rendered;
  const renderedStatements = isRendered ? [] : [renderedMediaJobStatement({ sourceId, sha256: original.sha256, at })];
  return {
    statements: [...linkMediaStatements({ sourceId, media: unlinked, at }), ...renderedStatements],
    isChanged: unlinked.length > 0 || !isRendered,
  };
}
