import type { RoleContext } from './context.types';

export type EmailAttachmentRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'mediaPreparationRepository' | 'unitOfWork'
>;
