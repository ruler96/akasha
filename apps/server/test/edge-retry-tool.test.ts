import { AgentRole, defaultBoxSlug, Domain, EdgeJobState, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callTool, obtainToken, toolContent } from './client';
import { withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { createOwner, type TestOwner } from './owners';

const FAILED_SOURCE_ID = 'source-retry-failed';
const DONE_SOURCE_ID = 'source-retry-done';
const INVALID_SOURCE_ID = 'source-retry-invalid';
const FAILED_CONTENT_HASH = 'c'.repeat(64);
const DONE_CONTENT_HASH = 'd'.repeat(64);
const INVALID_CONTENT_HASH = 'e'.repeat(64);
const BOX_SLUG = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
const PROMPT_VERSION = 'v1';
const MODEL = 'test-model';
const NOW = new Date().toISOString();

async function seedJobOf({
  repositories,
  sources,
  sourceId,
  contentSha256,
  state,
  lastError,
}: {
  repositories: BrainTestPorts['repositories'];
  sources: BrainTestPorts['sources'];
  sourceId: string;
  contentSha256: string;
  state: EdgeJobState;
  lastError: string | null;
}): Promise<void> {
  await sources.insertNoteSource({ sourceId, contentSha256, ingestedAt: NOW, boxSlug: BOX_SLUG });
  const { edgeJobs } = repositories;
  await repositories.unitOfWork.commit({
    operations: [edgeJobs.enqueueOperation({ sourceId, contentSha256, promptVersion: PROMPT_VERSION, model: MODEL, at: NOW })],
  });
  const job = (await edgeJobs.dueJobs({ limit: 10 })).find((candidate) => candidate.sourceId === sourceId);
  if (job === undefined) throw new Error(`No job queued for ${sourceId}`);
  await edgeJobs.claim({ id: job.id, at: NOW, promptVersion: PROMPT_VERSION, model: MODEL });
  await edgeJobs.finish({
    id: job.id,
    state,
    attempts: 3,
    lastError,
    costUsd: 0,
    at: NOW,
  });
}

async function ownerWithEdgeJobs(): Promise<{ owner: TestOwner; token: string }> {
  const owner = await createOwner();
  const { access_token: token } = await obtainToken({ owner, role: AgentRole.Owner });
  await withBrainPorts({
    owner,
    work: async ({ repositories, sources }) => {
      await seedJobOf({
        repositories,
        sources,
        sourceId: FAILED_SOURCE_ID,
        contentSha256: FAILED_CONTENT_HASH,
        state: EdgeJobState.Failed,
        lastError: 'Unavailable',
      });
      await seedJobOf({
        repositories,
        sources,
        sourceId: INVALID_SOURCE_ID,
        contentSha256: INVALID_CONTENT_HASH,
        state: EdgeJobState.Failed,
        lastError: 'InvalidResponse:choices',
      });
      await seedJobOf({
        repositories,
        sources,
        sourceId: DONE_SOURCE_ID,
        contentSha256: DONE_CONTENT_HASH,
        state: EdgeJobState.Done,
        lastError: null,
      });
    },
  });
  return { owner, token };
}

describe('extraction retry tool for edge jobs', () => {
  it('requeues a failed edge job from its first attempt and leaves a done one alone', async () => {
    const { owner, token } = await ownerWithEdgeJobs();
    expect(toolContent(await callTool({ token, name: Tool.ExtractionRetryFailed, args: {} }))).toEqual({ retried: 1 });
    await withBrainPorts({
      owner,
      work: async ({ repositories: { edgeJobs } }) => {
        const due = await edgeJobs.dueJobs({ limit: 10 });
        expect(due.map(({ sourceId, attempts }) => ({ sourceId, attempts }))).toEqual([{ sourceId: FAILED_SOURCE_ID, attempts: 0 }]);
        expect(await edgeJobs.failures({ limit: 10 })).toEqual([{ sourceId: INVALID_SOURCE_ID, lastError: 'InvalidResponse:choices' }]);
        expect(await edgeJobs.countByState()).toEqual(
          expect.arrayContaining([
            { state: EdgeJobState.Pending, count: 1 },
            { state: EdgeJobState.Done, count: 1 },
          ]),
        );
      },
    });
  });

  it('retries nothing the second time, because the requeued job is no longer failed', async () => {
    const { token } = await ownerWithEdgeJobs();
    await callTool({ token, name: Tool.ExtractionRetryFailed, args: {} });
    expect(toolContent(await callTool({ token, name: Tool.ExtractionRetryFailed, args: {} }))).toEqual({ retried: 0 });
  });
});
