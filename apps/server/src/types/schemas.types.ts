import { z } from 'zod';
import { intakeClassificationSchema } from '../schemas';

export type IntakeClassification = z.infer<typeof intakeClassificationSchema>;
