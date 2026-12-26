import { z } from 'zod';
import { ChunkKind } from './chunk-kind';
import { JUDGED_CHUNK_KINDS } from './constants';
import { EdgeConfidence } from './graph-enums';
import { RelationKind } from './contract';
import { EdgeRejectionReason, type EdgeRejection } from './edge-extractor-port';
import type { ProposedEdge } from './types/edge-extraction.types';

export const EDGE_VALID_FROM_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const edgeItemSchema = z.object({
  from: z.string(),
  relation: z.enum(RelationKind),
  label: z.string(),
  to: z.string(),
  evidence: z.string(),
  validFrom: z.string().regex(EDGE_VALID_FROM_PATTERN).nullable(),
  confidence: z.enum(EdgeConfidence),
});

export const judgedKindSchema = z.enum(ChunkKind).refine((kind) => JUDGED_CHUNK_KINDS.includes(kind));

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

export const chunkKindResponseSchema = z.object({
  kind: judgedKindSchema,
});

export const chunkEdgeResponseSchema = z.object({
  kind: judgedKindSchema,
  edges: z.array(z.unknown()),
});
