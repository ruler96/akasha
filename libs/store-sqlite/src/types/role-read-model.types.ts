import { type RoleCommitment } from '@akasha/core';

export type RoleCommitmentRow = Omit<RoleCommitment, 'owner'> & { owner: string | null };
