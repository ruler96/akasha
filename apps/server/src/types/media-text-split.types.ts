import { type RoleContext } from './context.types';

export type TextLayout = { headerLine: string | null; byteLength: number };

export type TextSplitRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'splitRepository' | 'unitOfWork' | 'verificationRepository'
>;
