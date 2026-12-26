import type { InviteRecord } from './types/invite-repository.types';

export type InviteRepository = {
  insertInvite({ invite }: { invite: InviteRecord }): Promise<void>;
};
