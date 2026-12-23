import { z } from 'zod';
import { ChunkKind, JUDGED_CHUNK_KINDS, RelationKind } from '@akasha/core';
import { OPENROUTER_CHUNK_SCHEMA_NAME, OPENROUTER_EDGE_SCHEMA_NAME, OPENROUTER_JUDGE_SCHEMA_NAME } from './constants';

const edgeItemSchema = z.object({
  from: z.string(),
  relation: z.enum(RelationKind),
  label: z.string(),
  to: z.string(),
  evidence: z.string(),
});

const edgeItemJsonSchema = {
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
};

const judgedKindSchema = z.enum(ChunkKind).refine((kind) => JUDGED_CHUNK_KINDS.includes(kind));

export const edgeResponseSchema = z.object({
  edges: z.array(edgeItemSchema),
});

export const EDGE_RESPONSE_JSON_SCHEMA = {
  name: OPENROUTER_EDGE_SCHEMA_NAME,
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['edges'],
    properties: {
      edges: { type: 'array', items: edgeItemJsonSchema },
    },
  },
};

export const chunkEdgeResponseSchema = z.object({
  kind: judgedKindSchema,
  edges: z.array(edgeItemSchema),
});

export const CHUNK_EDGE_RESPONSE_JSON_SCHEMA = {
  name: OPENROUTER_CHUNK_SCHEMA_NAME,
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'edges'],
    properties: {
      kind: { type: 'string', enum: JUDGED_CHUNK_KINDS },
      edges: { type: 'array', items: edgeItemJsonSchema },
    },
  },
};

export const chunkKindResponseSchema = z.object({
  kind: judgedKindSchema,
});

export const CHUNK_KIND_RESPONSE_JSON_SCHEMA = {
  name: OPENROUTER_JUDGE_SCHEMA_NAME,
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: JUDGED_CHUNK_KINDS },
    },
  },
};
