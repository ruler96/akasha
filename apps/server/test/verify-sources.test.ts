import { AgentRole, Divergence, Domain, MediaType, Sensitivity, Tool, VERIFY_SOURCES_MAX_COUNT } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain } from './brain';
import { callProtocol, callTool, listTools, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';

type Verified = {
  dryRun: boolean;
  sources: number;
  verified: number;
  unavailable: number;
  estimatedUsd: number;
  nextCursor: string | null;
};
type Row = Record<string, unknown>;

const WORK_BOX = 'work-personal';
const VAULT = { slug: 'work-vault', name: 'Work vault', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: true };

function itemOf({ reference, box }: { reference: string; box: string }): Record<string, unknown> {
  return {
    externalReference: reference,
    originalDate: '2019-03-04',
    box,
    sourceType: MediaType.Note,
    title: reference,
    text: `Quarterly planning notes ${reference}`,
    model: 'importer-test',
  };
}

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function seedUnverified({ token }: { token: string }): Promise<void> {
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: VAULT }))).toBeNull();
  const items = [
    itemOf({ reference: 'a', box: WORK_BOX }),
    itemOf({ reference: 'b', box: VAULT.slug }),
    itemOf({ reference: 'c', box: VAULT.slug }),
  ];
  expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items } }))).toBeNull();
}

async function verify({ token, args }: { token: string; args: Record<string, unknown> }): Promise<Verified> {
  const response = await callTool({ token, name: Tool.VerifySources, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Verified;
}

function rowsOf({ sql }: { sql: string }): Promise<Row[]> {
  return queryBrain({ owner: primaryOwner(), sql, params: [] });
}

async function storedCount(): Promise<number> {
  const [row] = await rowsOf({ sql: 'SELECT COUNT(*) AS count FROM sources' });
  return Number(row?.count);
}

async function verifiedReferences(): Promise<string[]> {
  const rows = await rowsOf({
    sql: 'SELECT s.external_reference AS reference FROM source_verification v JOIN sources s ON s.id = v.source_id WHERE s.external_reference IS NOT NULL ORDER BY s.external_reference',
  });
  return rows.map((row) => String(row.reference));
}

describe('verify_sources', () => {
  it('is listed for the owner only and refused to every other role', async () => {
    expect((await listTools({ token: await ownerToken() })).map((tool) => tool.name)).toContain(Tool.VerifySources);
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      expect((await listTools({ token })).map((tool) => tool.name)).not.toContain(Tool.VerifySources);
      const response = await callProtocol({
        token,
        method: 'tools/call',
        params: { name: Tool.VerifySources, arguments: { maxSources: 1 } },
      });
      expect(await response.text()).toContain('not found');
    }
  });

  it('a dry run estimates the cost and changes nothing', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const result = await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, dryRun: true } });
    expect(result).toMatchObject({ dryRun: true, sources: await storedCount(), verified: 0, nextCursor: null });
    expect(result.estimatedUsd).toBeGreaterThan(0);
    expect(await rowsOf({ sql: 'SELECT source_id FROM source_verification' })).toEqual([]);
    expect(await rowsOf({ sql: "SELECT id FROM sources WHERE divergences <> '[]'" })).toEqual([]);
  });

  it('verifies stored sources of every box, restricted included, and is idempotent', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const total = await storedCount();
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT } })).toMatchObject({
      dryRun: false,
      sources: total,
      verified: total,
      unavailable: 0,
      nextCursor: null,
    });
    expect(await verifiedReferences()).toEqual(['a', 'b', 'c']);
    expect(await rowsOf({ sql: 'SELECT DISTINCT divergences FROM sources WHERE external_reference IS NOT NULL' })).toEqual([
      { divergences: JSON.stringify([Divergence.DomainMismatch]) },
    ]);
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT } })).toMatchObject({ sources: 0, verified: 0 });
    const audited = await rowsOf({ sql: `SELECT COUNT(*) AS count FROM audit WHERE action = '${Tool.VerifySources}'` });
    expect(audited).toEqual([{ count: total }]);
  });

  it('stays inside the box slug', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, boxSlug: VAULT.slug } })).toMatchObject({ verified: 2 });
    expect(await verifiedReferences()).toEqual(['b', 'c']);
  });

  it('stays inside the source ids', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const [first] = await rowsOf({ sql: "SELECT id FROM sources WHERE external_reference = 'a'" });
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, sourceIds: [String(first?.id)] } })).toMatchObject({
      verified: 1,
    });
    expect(await verifiedReferences()).toEqual(['a']);
  });

  it('is bounded per call and resumes by cursor', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const total = await storedCount();
    const first = await verify({ token, args: { maxSources: 2 } });
    expect(first).toMatchObject({ sources: 2, verified: 2 });
    expect(first.nextCursor).not.toBeNull();
    const rest = await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, cursor: first.nextCursor } });
    expect(rest).toMatchObject({ sources: total - 2, verified: total - 2, nextCursor: null });
    expect(await verifiedReferences()).toEqual(['a', 'b', 'c']);
  });

  it('refuses a missing box and a bound above the maximum', async () => {
    const token = await ownerToken();
    expect(toolError(await callTool({ token, name: Tool.VerifySources, args: { maxSources: 1, boxSlug: 'nowhere' } }))).not.toBeNull();
    expect(
      toolError(await callTool({ token, name: Tool.VerifySources, args: { maxSources: VERIFY_SOURCES_MAX_COUNT + 1 } })),
    ).not.toBeNull();
  });
});
