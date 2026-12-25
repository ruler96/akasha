import { type WriteOperation } from '@akasha/core';
import { type RoleContext } from './context.types';

export type RenditionRepositories = Pick<RoleContext, 'mediaJobRepository' | 'mediaPreparationRepository'>;

export type RenditionPlan = { operations: WriteOperation[]; isChanged: boolean };
