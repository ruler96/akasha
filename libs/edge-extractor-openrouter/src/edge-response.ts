import { z } from 'zod';
import { RelationKind } from '@akasha/core';
import { OPENROUTER_EDGE_SCHEMA_NAME } from './constants';

export const edgeResponseSchema = z.object({
  edges: z.array(
    z.object({
      from: z.string(),
      relation: z.enum(RelationKind),
      label: z.string(),
      to: z.string(),
      evidence: z.string(),
    }),
  ),
});

export const EDGE_RESPONSE_JSON_SCHEMA = {
  name: OPENROUTER_EDGE_SCHEMA_NAME,
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['edges'],
    properties: {
      edges: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['from', 'relation', 'label', 'to', 'evidence'],
          properties: {
            from: { type: 'string' },
            relation: { type: 'string', enum: Object.values(RelationKind) },
            label: { type: 'string' },
            to: { type: 'string' },
            evidence: { type: 'string' },
          },
        },
      },
    },
  },
};
