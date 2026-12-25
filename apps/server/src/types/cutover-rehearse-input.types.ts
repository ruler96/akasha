import type { z } from 'zod';
import type { manifestSchema } from '../../scripts/cutover-rehearse-input';

export type ExportManifest = z.infer<typeof manifestSchema>;
