import { AgentRole, defaultBoxSlug, Domain, MediaType, Sensitivity, Tool, type SqlDatabase } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callProtocol, callTool, obtainToken, toolContent, toolError } from './client';
import { withBrain } from './brain';
import { createOwner, type TestOwner } from './owners';

const ELIGIBLE_TEXT = 'Helena é sócia da Brisa Tecnologia desde 2024';

async function rememberNote({
  token,
  slug,
  domain,
  sensitivity,
}: {
  token: string;
  slug: string;
  domain: Domain;
  sensitivity: Sensitivity;
}) {
  expect(
    toolError(
      await callTool({
        token,
        name: Tool.Remember,
        args: { sourceType: MediaType.Note, title: 'Nota', model: 'test', text: ELIGIBLE_TEXT, box: slug, domain, sensitivity },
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
  });
  await rememberNote({
    token,
    slug: defaultBoxSlug({ domain: Domain.Health, sensitivity: Sensitivity.Intimate }),
    domain: Domain.Health,
    sensitivity: Sensitivity.Intimate,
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
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: {} }))).toEqual({
      enqueued: 1,
      alreadyQueued: 0,
      ineligible: 1,
    });
    expect(toolContent(await callTool({ token, name: Tool.EdgeExtractionBacklog, args: {} }))).toEqual({
      enqueued: 0,
      alreadyQueued: 1,
      ineligible: 1,
    });
  });

  it('shows the queued jobs as pending in extraction_status and keeps them unfailed while no extractor is configured', async () => {
    const { owner, token } = await ownerWithSources();
    await clearEdgeJobs({ owner });
    await callTool({ token, name: Tool.EdgeExtractionBacklog, args: {} });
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
