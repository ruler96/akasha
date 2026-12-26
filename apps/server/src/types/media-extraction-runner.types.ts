import { type VerificationDecision } from '@akasha/core';
import { type RoleContext } from './context.types';

type MediaRange = { offset: number; length: number };

export type ReadMedia = ({ sha256, range }: { sha256: string; range: MediaRange | null }) => Promise<ArrayBuffer | null>;

export type MediaVerifier = ({ text }: { text: string }) => Promise<VerificationDecision | null>;

export type MediaRunnerRepositories = Pick<
  RoleContext,
  | 'auditLog'
  | 'edgeJobs'
  | 'edgeJobIdentity'
  | 'intakeRepository'
  | 'mediaJobRepository'
  | 'mediaPreparationRepository'
  | 'splitRepository'
  | 'unitOfWork'
  | 'verificationRepository'
>;
