import { type EdgeBacklogSource } from '@akasha/core';

export type BacklogSourceRow = Omit<EdgeBacklogSource, 'injectionSuspected'> & { injectionSuspected: number };
