import type { Domain, Sensitivity } from '../../src/contract';

export type SeedBox = { slug: string; domain: Domain; sensitivity: Sensitivity; restricted: boolean };

export type SeedSource = {
  sourceId: string;
  boxSlug: string;
  title: string;
  text: string;
  originalDate: string | null;
  injectionSuspected: boolean;
};
