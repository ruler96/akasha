import { MediaJobStatus, type LinkableMedia, type WriteOperation, JOB_INITIAL_ATTEMPTS } from '@akasha/core';
import { type RoleContext } from './types/context.types';
import type { RenditionRepositories, RenditionPlan } from './types/media-renditions.types';

async function unlinkedMediaOf({
  repositories,
  sourceId,
  original,
  renditions,
}: {
  repositories: RenditionRepositories;
  sourceId: string;
  original: LinkableMedia;
  renditions: LinkableMedia[];
}): Promise<LinkableMedia[]> {
  const linked = await repositories.mediaPreparationRepository.linkedMediaOfSource({ sourceId });
  return [original, ...renditions].filter((media) => !linked.includes(media.sha256));
}

export async function batchLinkOperationsOf({
  repositories,
  sourceId,
  original,
  renditions,
  at,
}: {
  repositories: RenditionRepositories;
  sourceId: string;
  original: LinkableMedia;
  renditions: LinkableMedia[];
  at: string;
}): Promise<WriteOperation[]> {
  const unlinked = await unlinkedMediaOf({ repositories, sourceId, original, renditions });
  return [repositories.mediaJobRepository.linkOperation({ sourceId, media: unlinked, initialAttempts: JOB_INITIAL_ATTEMPTS, at })];
}

export async function renditionPlanOf({
  repositories,
  sourceId,
  original,
  renditions,
  at,
  note,
}: {
  repositories: RenditionRepositories;
  sourceId: string;
  original: LinkableMedia;
  renditions: LinkableMedia[];
  at: string;
  note: string | null;
}): Promise<RenditionPlan> {
  const { mediaJobRepository } = repositories;
  const unlinked = await unlinkedMediaOf({ repositories, sourceId, original, renditions });
  const jobStatus = await mediaJobRepository.mediaJobStatusOf({ sourceId, sha256: original.sha256 });
  const isRendered = jobStatus === MediaJobStatus.Rendered;
  const isNoteUnchanged = isRendered && note === null;
  const renderedOperations = isNoteUnchanged ? [] : [mediaJobRepository.renderedOperation({ sourceId, sha256: original.sha256, at, note })];
  return {
    operations: [
      mediaJobRepository.linkOperation({ sourceId, media: unlinked, initialAttempts: JOB_INITIAL_ATTEMPTS, at }),
      ...renderedOperations,
    ],
    isChanged: unlinked.length > 0 || !isRendered || note !== null,
  };
}
