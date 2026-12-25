import type { MediaType } from '@akasha/core';

export type TotalityEntry = { sourceType: MediaType; file: string | null; mime: string; lastPartTerm?: string };
