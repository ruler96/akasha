import type { z } from 'zod';
import type { intakeClassificationSchema } from '../schemas';

export type IntakeClassification = z.infer<typeof intakeClassificationSchema>;
