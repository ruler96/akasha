import type { RoleContext } from './context.types';

export type TextSplitRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'splitRepository' | 'unitOfWork' | 'verificationRepository'
>;
