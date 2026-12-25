import { EdgeConfidence, JUDGED_CHUNK_KINDS, RelationKind, EDGE_VALID_FROM_PATTERN } from '@akasha/core';
import { OPENROUTER_CHUNK_SCHEMA_NAME, OPENROUTER_EDGE_SCHEMA_NAME, OPENROUTER_JUDGE_SCHEMA_NAME } from '../constants';

const edgeItemJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'relation', 'label', 'to', 'evidence', 'validFrom', 'confidence'],
  properties: {
    from: { type: 'string' },
    relation: { type: 'string', enum: Object.values(RelationKind) },
    label: { type: 'string' },
    to: { type: 'string' },
    evidence: { type: 'string' },
    validFrom: { type: ['string', 'null'], pattern: EDGE_VALID_FROM_PATTERN.source },
    confidence: { type: 'string', enum: Object.values(EdgeConfidence) },
  },
};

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
