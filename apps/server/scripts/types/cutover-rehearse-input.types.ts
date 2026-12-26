import { z } from 'zod';
import { manifestSchema } from '../cutover-rehearse-input';

export type ExportManifest = z.infer<typeof manifestSchema>;
