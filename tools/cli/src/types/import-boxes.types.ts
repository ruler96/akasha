import type { z } from 'zod';
import type { boxDefinitionSchema } from '../import-boxes';
import type { OutputTextKey } from '@akasha/core';

export type BoxDefinition = z.infer<typeof boxDefinitionSchema>;

export type FieldDifference = { key: OutputTextKey; existing: string; expected: string };

export type BoxDifference = { slug: string; differences: FieldDifference[] };

export type BoxesOutcome = { created: string[]; differing: BoxDifference[] };
