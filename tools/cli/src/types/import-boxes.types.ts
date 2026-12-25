import type { OutputTextKey } from '@akasha/core';

export type FieldDifference = { key: OutputTextKey; existing: string; expected: string };
export type BoxDifference = { slug: string; differences: FieldDifference[] };
export type BoxesOutcome = { created: string[]; differing: BoxDifference[] };
