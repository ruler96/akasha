import {
  judgedKindCountsOf,
  AgentRole,
  defaultBoxSlug,
  Domain,
  EdgeEligibility,
  MediaType,
  Sensitivity,
  Tool,
  type EdgeIneligibility,
  type SqlDatabase,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callProtocol, callTool, obtainToken, toolContent, toolError } from './client';
import { withBrain } from './brain';
import { createOwner, type TestOwner } from './owners';
import { EDGE_BACKLOG_MAX_LIMIT } from '../src/constants';

const NO_JUDGED_KINDS = judgedKindCountsOf({ tallies: [], ignoredKinds: [] });

const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
};

const ELIGIBLE_TEXT = 'Helena é sócia da Brisa Tecnologia desde 2024';
const OTHER_ELIGIBLE_TEXT = 'Helena é sócia da Brisa Tecnologia desde 2025';
const BACKLOG_LIMIT = 10;

async function rememberNote({
  token,
  slug,
  domain,
  sensitivity,
  text,
}: {
  token: string;
  slug: string;
  domain: Domain;
  sensitivity: Sensitivity;
  text: string;
}) {
  expect(
    toolError(
      await callTool({
        token,
        name: Tool.Remember,
        args: { sourceType: MediaType.Note, title: 'Nota', model: 'test', text, box: slug, domain, sensitivity },
      }),
    ),
  ).toBeNull();
}

async function ownerWithSources(): Promise<{ owner: TestOwner; token: string }> {
  const owner = await createOwner();
  const { access_token: token } = await obtainToken({ owner, role: AgentRole.Owner });
  await rememberNote({
    token,
    slug: defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal }),
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    text: ELIGIBLE_TEXT,
  });
  await rememberNote({
    token,
    slug: defaultBoxSlug({ domain: Domain.Health, sensitivity: Sensitivity.Intimate }),
    domain: Domain.Health,
    sensitivity: Sensitivity.Intimate,
    text: ELIGIBLE_TEXT,
  });
  return { owner, token };
}

async function clearEdgeJobs({ owner }: { owner: TestOwner }): Promise<void> {
  await withBrain({ owner, work: (database: SqlDatabase) => database.run({ sql: 'DELETE FROM edge_jobs', params: [] }) });
}

describe('edge extraction backlog tool', () => {
  it('queues the eligible existing sources once, leaves the ineligible ones out, and queues nothing on a second call', async () => {
    const { owner, token } = await ownerWithSources();
    await clearEdgeJobs({ owner });
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: BACKLOG_LIMIT } }))).toEqual({
      enqueued: 1,
      alreadyQueued: 0,
      ineligible: 1,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.AboveCeiling]: 1 },
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: BACKLOG_LIMIT } }))).toEqual({
      enqueued: 0,
      alreadyQueued: 1,
      ineligible: 1,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.AboveCeiling]: 1 },
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });
  });

  it('continues where the previous call stopped when the limit cuts the backlog short', async () => {
    const owner = await createOwner();
    const { access_token: token } = await obtainToken({ owner, role: AgentRole.Owner });
    const slug = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await rememberNote({ token, slug, domain: Domain.Work, sensitivity: Sensitivity.Personal, text: ELIGIBLE_TEXT });
    await rememberNote({ token, slug, domain: Domain.Work, sensitivity: Sensitivity.Personal, text: OTHER_ELIGIBLE_TEXT });
    await clearEdgeJobs({ owner });
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: 1 } }))).toEqual({
      enqueued: 1,
      alreadyQueued: 0,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 1,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: 1 } }))).toEqual({
      enqueued: 1,
      alreadyQueued: 1,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: 1 } }))).toEqual({
      enqueued: 0,
      alreadyQueued: 2,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });
  });

  it('refuses a missing or out of range limit', async () => {
    const { token } = await ownerWithSources();
    expect(toolError(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: {} }))).not.toBeNull();
    expect(toolError(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: 0 } }))).not.toBeNull();
    expect(
      toolError(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: EDGE_BACKLOG_MAX_LIMIT + 1 } })),
    ).not.toBeNull();
  });

  it('shows the queued jobs as pending in extraction_status and keeps them unfailed while no extractor is configured', async () => {
    const { owner, token } = await ownerWithSources();
    await clearEdgeJobs({ owner });
    await callTool({ token, name: Tool.EdgeExtractionBacklog, args: { limit: BACKLOG_LIMIT } });
    const status = toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: {} })) as {
      edgeExtraction: { edgeExtractor: string; countByState: Record<string, number>; failures: unknown[] };
    };
    expect(status.edgeExtraction).toMatchObject({
      edgeExtractor: 'not_configured',
      countByState: { Pending: 1, Failed: 0 },
      failures: [],
    });
  });

  it('is refused to every other role', async () => {
    const { owner } = await ownerWithSources();
    const mentor = await obtainToken({ owner, role: AgentRole.Mentor });
    const response = await callProtocol({
      token: mentor.access_token,
      method: 'tools/call',
      params: { name: Tool.EdgeExtractionBacklog, arguments: {} },
    });
    expect(await response.text()).toContain('not found');
  });
});
