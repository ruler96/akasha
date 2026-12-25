import {
  AgentRole,
  ChunkKind,
  defaultBoxSlug,
  Domain,
  EdgeConfidence,
  EdgeJobState,
  EdgeRejectionReason,
  MediaType,
  RelationKind,
  Sensitivity,
  Tool,
  type SqlDatabase,
  type SqlParameter,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { withBrain } from './brain';
import { createOwner, type TestOwner } from './owners';

const ELIGIBLE_TEXT = 'Helena é sócia da Brisa Tecnologia desde 2024';
const CLIENT_MODEL = 'client-model-test';
const PAST_INSTANT = '2000-01-01T00:00:00.000Z';
const SPOUSE_EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'sócia da Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Explicit,
};
const UNGROUNDED_EDGE = { ...SPOUSE_EDGE, evidence: 'frase que o texto não tem' };

type ClaimedJob = { jobId: number; leaseId: string; sourceId: string; windows: { index: number; text: string }[] };

async function ownerWithPendingNote(): Promise<{ owner: TestOwner; token: string }> {
  const owner = await createOwner();
  const { access_token: token } = await obtainToken({ owner, role: AgentRole.Owner });
  expect(
    toolError(
      await callTool({
        token,
        name: Tool.Remember,
        args: {
          sourceType: MediaType.Note,
          title: 'Nota',
          model: 'test',
          text: ELIGIBLE_TEXT,
          box: defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal }),
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
        },
      }),
    ),
  ).toBeNull();
  return { owner, token };
}

async function claimOne({ token }: { token: string }): Promise<ClaimedJob> {
  const response = await callTool({ token, name: Tool.EdgeJobsClaim, args: { limit: 1 } });
  expect(toolError(response)).toBeNull();
  const [job] = toolContent(response) as ClaimedJob[];
  if (job === undefined) throw new Error('Expected a claimed edge job');
  return job;
}

function submitArgs({ job, leaseId = job.leaseId, edges = [SPOUSE_EDGE] }: { job: ClaimedJob; leaseId?: string; edges?: unknown[] }) {
  return {
    jobId: job.jobId,
    leaseId,
    model: CLIENT_MODEL,
    windows: [{ index: 0, kind: ChunkKind.PersonalNote, edges }],
  };
}

async function jobRows({ owner, jobId }: { owner: TestOwner; jobId: number }) {
  return withBrain({
    owner,
    work: (database: SqlDatabase) =>
      database.all<{ state: string; leaseId: string | null; costUsd: number }>({
        sql: 'SELECT state, lease_id AS leaseId, cost_usd AS costUsd FROM edge_jobs WHERE id = ?',
        params: [jobId],
      }),
  });
}

async function rowsOf<Row>({ owner, sql, params = [] }: { owner: TestOwner; sql: string; params?: SqlParameter[] }): Promise<Row[]> {
  return withBrain({ owner, work: (database: SqlDatabase) => database.all<Row>({ sql, params }) });
}

async function countOf({ owner, sql, params = [] }: { owner: TestOwner; sql: string; params?: SqlParameter[] }): Promise<number> {
  return (await rowsOf<{ count: number }>({ owner, sql, params })).reduce((total, row) => total + row.count, 0);
}

describe('client edge extraction tools', () => {
  it('leases the pending job so the runner no longer selects it, and returns its windows and instructions', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    expect(job.windows).toEqual([expect.objectContaining({ index: 0, text: ELIGIBLE_TEXT })]);
    expect(job).toEqual(expect.objectContaining({ leaseId: expect.any(String), instructions: expect.stringContaining('<role>') }));
    expect(await jobRows({ owner, jobId: job.jobId })).toEqual([{ state: EdgeJobState.Running, leaseId: job.leaseId, costUsd: 0 }]);
    expect(await withBrain({ owner, work: (_database, _storage, repositories) => repositories.edgeJobs.dueJobs({ limit: 10 }) })).toEqual(
      [],
    );
  });

  it('saves a grounded submission as Done with cost 0 and the edges visible', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    const before = await countOf({ owner, sql: 'SELECT COUNT(*) AS count FROM edges_unified' });
    const response = await callTool({ token, name: Tool.EdgeJobsSubmit, args: submitArgs({ job }) });
    expect(toolError(response)).toBeNull();
    expect(await jobRows({ owner, jobId: job.jobId })).toEqual([{ state: EdgeJobState.Done, leaseId: null, costUsd: 0 }]);
    expect(await countOf({ owner, sql: 'SELECT COUNT(*) AS count FROM edges_unified' })).toBeGreaterThan(before);
    expect(
      await countOf({ owner, sql: 'SELECT COUNT(*) AS count FROM edge_chunk_judgments WHERE prompt_version = ?', params: ['v3'] }),
    ).toBeGreaterThan(0);
  });

  it('refuses a second submission of the same job, and nothing is saved twice', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    await callTool({ token, name: Tool.EdgeJobsSubmit, args: submitArgs({ job }) });
    const edgesAfterFirst = await countOf({ owner, sql: 'SELECT COUNT(*) AS count FROM edges_unified' });
    const second = toolError(await callTool({ token, name: Tool.EdgeJobsSubmit, args: submitArgs({ job }) }));
    expect(second).toContain('not leased');
    expect(await countOf({ owner, sql: 'SELECT COUNT(*) AS count FROM edges_unified' })).toBe(edgesAfterFirst);
  });

  it('refuses a submission with a lease that is not the job lease and keeps the job leased', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    const refusal = toolError(await callTool({ token, name: Tool.EdgeJobsSubmit, args: submitArgs({ job, leaseId: 'other-lease' }) }));
    expect(refusal).toContain('does not match');
    expect(await jobRows({ owner, jobId: job.jobId })).toEqual([{ state: EdgeJobState.Running, leaseId: job.leaseId, costUsd: 0 }]);
  });

  it('refuses a submission after the lease expired and puts the job back in the queue', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    await withBrain({
      owner,
      work: (database: SqlDatabase) =>
        database.run({ sql: 'UPDATE edge_jobs SET updated_at = ? WHERE id = ?', params: [PAST_INSTANT, job.jobId] }),
    });
    const refusal = toolError(await callTool({ token, name: Tool.EdgeJobsSubmit, args: submitArgs({ job }) }));
    expect(refusal).toContain('expired');
    expect(await jobRows({ owner, jobId: job.jobId })).toEqual([{ state: EdgeJobState.Pending, leaseId: null, costUsd: 0 }]);
  });

  it('counts an edge its window does not ground as rejected, like the server does', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    await callTool({ token, name: Tool.EdgeJobsSubmit, args: submitArgs({ job, edges: [UNGROUNDED_EDGE] }) });
    expect(
      await countOf({
        owner,
        sql: 'SELECT count FROM edge_job_rejections WHERE edge_job_id = ? AND reason = ?',
        params: [job.jobId, EdgeRejectionReason.Ungrounded],
      }),
    ).toBe(1);
    expect(await jobRows({ owner, jobId: job.jobId })).toEqual([{ state: EdgeJobState.Done, leaseId: null, costUsd: 0 }]);
  });

  it('refuses a submission whose windows do not match the source and saves nothing', async () => {
    const { owner, token } = await ownerWithPendingNote();
    const job = await claimOne({ token });
    const refusal = toolError(
      await callTool({
        token,
        name: Tool.EdgeJobsSubmit,
        args: { jobId: job.jobId, leaseId: job.leaseId, model: CLIENT_MODEL, windows: [{ index: 7, kind: ChunkKind.Code, edges: [] }] },
      }),
    );
    expect(refusal).toContain('does not exist in the source');
    expect(await countOf({ owner, sql: 'SELECT COUNT(*) AS count FROM edge_chunk_judgments' })).toBe(0);
    expect(await jobRows({ owner, jobId: job.jobId })).toEqual([{ state: EdgeJobState.Running, leaseId: job.leaseId, costUsd: 0 }]);
  });
});
