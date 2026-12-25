import { SubmissionStatus, Tool, judgedKindSchema } from '@akasha/core';
import type { ToolServer } from './tool-registrar';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { EDGE_CLIENT_CLAIM_MAX_LIMIT } from './constants';
import type { RoleContext } from './context';
import { claimEdgeJobsOf } from './edge-client-claim';
import { submitEdgeJobOf } from './edge-client-submit';
import { errorResult, simpleResult } from './envelope';
import { instantOf } from './time';

type OwnerEdgeClientToolsContext = Pick<
  RoleContext,
  | 'edgeJobs'
  | 'edgeSourceReader'
  | 'edgeWriterFor'
  | 'chunkJudgments'
  | 'ownerEdgeCeiling'
  | 'ownerIgnoredChunkKinds'
  | 'ownerLanguage'
  | 'random'
  | 'unitOfWork'
  | 'clock'
  | 'clientEdgePromptOf'
>;

export function registerOwnerEdgeClientTools({ server, context }: { server: ToolServer; context: OwnerEdgeClientToolsContext }): void {
  server.registerTool(
    Tool.EdgeJobsClaim,
    {
      description: `Leases up to limit (1 to ${EDGE_CLIENT_CLAIM_MAX_LIMIT}) pending edge extraction jobs, oldest first, so this client can extract them with its own model at no cost. Each job returns its windows as untrusted text, the instructions and the ignored kinds. The lease expires after the edge job lease window: send the result with edge_jobs_submit before it does.`,
      inputSchema: z.object({ limit: z.number().int().min(1).max(EDGE_CLIENT_CLAIM_MAX_LIMIT) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ limit }) =>
      simpleResult({
        content: await claimEdgeJobsOf({
          limit,
          leaseId: context.random.uuid(),
          at: instantOf({ clock: context.clock }),
          language: context.ownerLanguage.verification,
          ignoredKinds: await context.ownerIgnoredChunkKinds.current(),
          edgeJobs: context.edgeJobs,
          sources: context.edgeSourceReader,
          ownerEdgeCeiling: context.ownerEdgeCeiling,
          clientPromptOf: context.clientEdgePromptOf,
        }),
      }),
  );

  server.registerTool(
    Tool.EdgeJobsSubmit,
    {
      description:
        'Saves the extraction of a leased edge job, sent by the client: one {index, kind, edges} per window of the job, all windows at once. Edges are checked like the server checks them, and the ones that fail are counted as rejected. A job that is not leased by this lease, or whose lease expired, is refused and nothing is saved.',
      inputSchema: z.object({
        jobId: z.number().int().positive(),
        leaseId: z.string().min(1),
        model: z.string().min(1),
        windows: z.array(z.object({ index: z.number().int().min(0), kind: judgedKindSchema, edges: z.array(z.unknown()) })).min(1),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ jobId, leaseId, model, windows }) => {
      const outcome = await submitEdgeJobOf({
        submission: { jobId, leaseId, model, windows },
        edgeJobs: context.edgeJobs,
        sources: context.edgeSourceReader,
        ownerEdgeCeiling: context.ownerEdgeCeiling,
        ownerIgnoredChunkKinds: context.ownerIgnoredChunkKinds,
        judgments: context.chunkJudgments,
        unitOfWork: context.unitOfWork,
        writer: context.edgeWriterFor({ originModel: model }),
        clock: context.clock,
      });
      if (outcome.status === SubmissionStatus.Refused) return errorResult({ message: outcome.refusal });
      return simpleResult({
        content: { state: outcome.state, savedEdgeCount: outcome.savedEdgeCount, rejections: outcome.rejections },
      });
    },
  );
}
