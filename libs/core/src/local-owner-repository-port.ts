import type { LocalEnrollmentRecord } from './types/local-owner-repository.types';

export type LocalOwnerRepository = {
  enrollPasskey({ enrollment }: { enrollment: LocalEnrollmentRecord }): Promise<void>;
};
