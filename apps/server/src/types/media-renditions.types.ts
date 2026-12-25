import type { RoleContext } from './context.types';
import type { WriteOperation } from '@akasha/core';

export type RenditionRepositories = Pick<RoleContext, 'mediaJobRepository' | 'mediaPreparationRepository'>;
export type RenditionPlan = { operations: WriteOperation[]; isChanged: boolean };
