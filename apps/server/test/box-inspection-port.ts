import type { Domain, Sensitivity } from '@akasha/core';

export type BoxRow = { slug: string; restricted: number; name: string; archived_at: string | null };

type BoxSeed = { slug: string; name: string; domain: Domain; sensitivity: Sensitivity; createdAt: string };

export type BoxInspectionPort = {
  boxRows(): Promise<BoxRow[]>;
  boxIdsBySlug({ slug }: { slug: string }): Promise<number[]>;
  boxIdsBySlugPrefix({ prefix }: { prefix: string }): Promise<{ id: number; slug: string }[]>;
  insertBoxes({ boxes }: { boxes: BoxSeed[] }): Promise<void>;
};
