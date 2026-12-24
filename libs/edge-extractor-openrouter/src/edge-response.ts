import { z } from 'zod';
import {
  ChunkKind,
  EdgeConfidence,
  EdgeRejectionReason,
  JUDGED_CHUNK_KINDS,
  RelationKind,
  type EdgeRejection,
  type ProposedEdge,
} from '@akasha/core';
import {
  EDGE_VALID_FROM_PATTERN,
  OPENROUTER_CHUNK_SCHEMA_NAME,
  OPENROUTER_EDGE_SCHEMA_NAME,
  OPENROUTER_JUDGE_SCHEMA_NAME,
} from './constants';

const edgeItemSchema = z.object({
  from: z.string(),
  relation: z.enum(RelationKind),
  label: z.string(),
  to: z.string(),
  evidence: z.string(),
  validFrom: z.string().regex(EDGE_VALID_FROM_PATTERN).nullable(),
  confidence: z.enum(EdgeConfidence),
});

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

const judgedKindSchema = z.enum(ChunkKind).refine((kind) => JUDGED_CHUNK_KINDS.includes(kind));

export const edgeResponseSchema = z.object({
  edges: z.array(z.unknown()),
});

export function acceptedEdgesOf({ rawEdges }: { rawEdges: unknown[] }): { edges: ProposedEdge[]; rejections: EdgeRejection[] } {
  const parsedEdges = rawEdges.map((rawEdge) => edgeItemSchema.safeParse(rawEdge));
  const edges = parsedEdges.flatMap((parsedEdge) => (parsedEdge.success ? [parsedEdge.data] : []));
  const rejections = parsedEdges.flatMap((parsedEdge) =>
    parsedEdge.success ? [] : [{ reason: rejectionReasonOf({ error: parsedEdge.error }), count: 1 }],
  );
  return { edges, rejections };
}

function rejectionReasonOf({ error }: { error: z.ZodError }): EdgeRejectionReason {
  const field = firstFieldOf({ error, fallback: EdgeRejectionReason.Unreadable });
  const reason = Object.values(EdgeRejectionReason).find((candidate) => candidate === field);
  if (reason === undefined) return EdgeRejectionReason.Unreadable;
  return reason;
}

export function firstFieldOf({ error, fallback }: { error: z.ZodError; fallback: string }): string {
  const [field] = error.issues.flatMap(({ path }) => path.slice(0, 1));
  return field === undefined ? fallback : String(field);
}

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
  edges: z.array(z.unknown()),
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
