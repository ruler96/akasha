import { SubmissionStatus, Tool, judgedKindSchema } from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { EDGE_CLIENT_CLAIM_MAX_LIMIT } from './constants';
import { type RoleContext } from './types/context.types';
import { claimEdgeJobsOf } from './edge-client-claim';
import { edgeJobWindowOf } from './edge-client-window';
import { submitEdgeJobOf } from './edge-client-submit';
import { errorResult, simpleResult } from './envelope';
import { instantOf } from './time';
import {
  EDGE_JOBS_CLAIM_DESCRIPTION,
  EDGE_JOBS_WINDOW_DESCRIPTION,
  EDGE_JOBS_SUBMIT_DESCRIPTION,
} from './prompts/owner-edge-client-tool-descriptions.prompt';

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
  | 'digest'
  | 'unitOfWork'
  | 'clock'
  | 'clientEdgePromptOf'
>;

export function registerOwnerEdgeClientTools({ server, context }: { server: ToolServer; context: OwnerEdgeClientToolsContext }): void {
  server.registerTool(
    Tool.EdgeJobsClaim,
    {
      description: EDGE_JOBS_CLAIM_DESCRIPTION,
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
          digest: context.digest,
        }),
      }),
  );

  server.registerTool(
    Tool.EdgeJobsWindow,
    {
      description: EDGE_JOBS_WINDOW_DESCRIPTION,
      inputSchema: z.object({
        jobId: z.number().int().positive(),
        leaseId: z.string().min(1),
        index: z.number().int().min(0),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ jobId, leaseId, index }) => {
      const outcome = await edgeJobWindowOf({
        jobId,
        leaseId,
        index,
        edgeJobs: context.edgeJobs,
        sources: context.edgeSourceReader,
        ownerEdgeCeiling: context.ownerEdgeCeiling,
        clock: context.clock,
        digest: context.digest,
      });
      if (outcome.status === SubmissionStatus.Refused) return errorResult({ message: outcome.refusal });
      return simpleResult({ content: outcome.window });
    },
  );

  server.registerTool(
    Tool.EdgeJobsSubmit,
    {
      description: EDGE_JOBS_SUBMIT_DESCRIPTION,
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
        digest: context.digest,
      });
      if (outcome.status === SubmissionStatus.Refused) return errorResult({ message: outcome.refusal });
      return simpleResult({
        content: { state: outcome.state, savedEdgeCount: outcome.savedEdgeCount, rejections: outcome.rejections },
      });
    },
  );
}
