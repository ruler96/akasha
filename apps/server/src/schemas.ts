import { z } from 'zod';

export const classificationSchema = z.object({
  facts: z.array(
    z.object({
      subject: z.string().min(1),
      predicate: z.string().min(1),
      object: z.string().min(1),
      validFrom: z.iso.date(),
      confidence: z.number().min(0).max(1),
    }),
  ),
});

export const intakeClassificationSchema = classificationSchema.extend({
  people: z.array(z.object({ canonical: z.string().min(1), mention: z.string().min(1) })),
  dates: z.array(z.object({ iso: z.iso.date(), what: z.string().min(1) })),
  commitments: z.array(z.object({ who: z.string().min(1), what: z.string().min(1), due: z.iso.date() })),
});

export type IntakeClassification = z.infer<typeof intakeClassificationSchema>;
