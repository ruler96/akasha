import { type DueMediaJob, type LinkableMedia, type WriteOperation, JOB_INITIAL_ATTEMPTS } from '@akasha/core';
import { type RenditionRepositories } from './types/media-renditions.types';

export async function linkAttachmentOperationsOf({
  repositories,
  original,
  attachments,
  at,
}: {
  repositories: RenditionRepositories;
  original: DueMediaJob;
  attachments: LinkableMedia[];
  at: string;
}): Promise<WriteOperation[]> {
  const { mediaJobRepository, mediaPreparationRepository } = repositories;
  const sourceIds = await mediaPreparationRepository.sourcesLinkingMedia({ sha256: original.sha256 });
  return Promise.all(
    sourceIds.map(async (sourceId) => {
      const linked = await mediaPreparationRepository.linkedMediaOfSource({ sourceId });
      return mediaJobRepository.linkOperation({
        sourceId,
        media: attachments.filter((media) => !linked.includes(media.sha256)),
        initialAttempts: JOB_INITIAL_ATTEMPTS,
        at,
      });
    }),
  );
}
