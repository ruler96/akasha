import {
  AgentRole,
  Divergence,
  Domain,
  VerificationLanguage,
  MediaType,
  Sensitivity,
  Tool,
  VERIFY_SOURCES_MAX_COUNT,
  VERIFY_SOURCES_RATE_LIMIT,
  VERIFICATION_QUESTION_TEXTS,
} from '@akasha/core';
import { estimateJevCostUsd, buildJevBody } from '@akasha/jev-client';
import { describe, expect, it } from 'vitest';
import { queryBrain, withBrain } from './brain';
import { BASIC_INTAKE, callProtocol, callTool, listTools, obtainToken, toolContent, toolError, toolText } from './client';
import { callToolWithGrant } from './grant-client';
import { primaryOwner } from './owners';
import { RENDEZVOUS_MARKER } from './typesafe-fake';

const FIFTY_SECONDS_MILLISECONDS = 50_000;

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
    const result = await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, dryRun: true, includeUnrecorded: true } });
    expect(result).toMatchObject({ dryRun: true, sources: await storedCount(), verified: 0, nextCursor: null });
    expect(result.estimatedUsd).toBeGreaterThan(0);
    expect(await rowsOf({ sql: 'SELECT source_id FROM source_verification' })).toEqual([]);
    expect(await rowsOf({ sql: "SELECT id FROM sources WHERE divergences <> '[]'" })).toEqual([]);
  });

  it('verifies stored sources of every box, restricted included, and is idempotent', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const total = await storedCount();
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true } })).toMatchObject({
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
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true } })).toMatchObject({
      sources: 0,
      verified: 0,
    });
    const audited = await rowsOf({ sql: `SELECT COUNT(*) AS count FROM audit WHERE action = '${Tool.VerifySources}'` });
    expect(audited).toEqual([{ count: total }]);
  });

  it('stays inside the box slug', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    expect(
      await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, boxSlug: VAULT.slug, includeUnrecorded: true } }),
    ).toMatchObject({ verified: 2 });
    expect(await verifiedReferences()).toEqual(['b', 'c']);
  });

  it('stays inside the source ids', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const [first] = await rowsOf({ sql: "SELECT id FROM sources WHERE external_reference = 'a'" });
    expect(
      await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, sourceIds: [String(first?.id)], includeUnrecorded: true } }),
    ).toMatchObject({
      verified: 1,
    });
    expect(await verifiedReferences()).toEqual(['a']);
  });

  it('is bounded per call and resumes by cursor', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const total = await storedCount();
    const first = await verify({ token, args: { maxSources: 2, includeUnrecorded: true } });
    expect(first).toMatchObject({ sources: 2, verified: 2 });
    expect(first.nextCursor).not.toBeNull();
    const rest = await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, cursor: first.nextCursor, includeUnrecorded: true } });
    expect(rest).toMatchObject({ sources: total - 2, verified: total - 2, nextCursor: null });
    expect(await verifiedReferences()).toEqual(['a', 'b', 'c']);
  });

  it('never touches an unrecorded source without includeUnrecorded, and verifies a requested one', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    const total = await storedCount();
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT } })).toMatchObject({ sources: 0, verified: 0 });
    await withBrain({
      owner: primaryOwner(),
      work: (database) =>
        database.run({
          sql: "INSERT INTO source_verification (source_id, requested_at) SELECT id, '2026-12-17T00:00:00.000Z' FROM sources WHERE external_reference = 'b'",
          params: [],
        }),
    });
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT } })).toMatchObject({ sources: 1, verified: 1 });
    expect(await verifiedReferences()).toEqual(['b']);
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true } })).toMatchObject({
      sources: total - 1,
      verified: total - 1,
    });
    expect(await verifiedReferences()).toEqual(['a', 'b', 'c']);
  });

  it('records the request at intake only for items that ask, and leaves an opt-out alone', async () => {
    const token = await ownerToken();
    const items = [
      { ...itemOf({ reference: 'asked', box: WORK_BOX }), verify: true },
      { ...itemOf({ reference: 'declined', box: WORK_BOX }), verify: false },
    ];
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items } }))).toBeNull();
    expect(
      await rowsOf({
        sql: 'SELECT s.external_reference AS reference, v.verified_at IS NOT NULL AS answered FROM source_verification v JOIN sources s ON s.id = v.source_id',
      }),
    ).toEqual([{ reference: 'asked', answered: 1 }]);
    expect(await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT } })).toMatchObject({ sources: 0 });
  });

  it('drops the verifier unavailable flag when a later verification succeeds', async () => {
    const token = await ownerToken();
    await seedUnverified({ token });
    await withBrain({
      owner: primaryOwner(),
      work: (database) =>
        database.run({
          sql: 'UPDATE sources SET divergences = ? WHERE external_reference = ?',
          params: [JSON.stringify([Divergence.VerifierUnavailable]), 'a'],
        }),
    });
    await verify({ token, args: { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true } });
    expect(await rowsOf({ sql: "SELECT divergences FROM sources WHERE external_reference = 'a'" })).toEqual([
      { divergences: JSON.stringify([Divergence.DomainMismatch]) },
    ]);
  });

  it('estimates a short note from the real request body', async () => {
    const token = await ownerToken();
    const text = 'Short note';
    const item = { ...itemOf({ reference: 'short', box: WORK_BOX }), text };
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items: [item] } }))).toBeNull();
    const result = await verify({ token, args: { maxSources: 1, dryRun: true, includeUnrecorded: true } });
    const expected = estimateJevCostUsd({
      body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[VerificationLanguage.Portuguese] }),
    });
    expect(result.estimatedUsd).toBeCloseTo(expected, 10);
  });

  it('sends the stored text of the source queue', async () => {
    const token = await ownerToken();
    const item = { ...itemOf({ reference: 'padded', box: WORK_BOX }), text: '  First line  \n\n\nSecond line' };
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items: [item] } }))).toBeNull();
    const result = await verify({ token, args: { maxSources: 1, dryRun: true, includeUnrecorded: true } });
    const stored = 'First line\nSecond line';
    expect(result.estimatedUsd).toBeCloseTo(
      estimateJevCostUsd({
        body: buildJevBody({ text: stored, questionTexts: VERIFICATION_QUESTION_TEXTS[VerificationLanguage.Portuguese] }),
      }),
      10,
    );
  });

  it('answers that a verification is already running to a concurrent call', async () => {
    const token = await ownerToken();
    const blocked = { ...itemOf({ reference: 'blocked', box: WORK_BOX }), text: `Held at the verifier ${RENDEZVOUS_MARKER}` };
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items: [blocked] } }))).toBeNull();
    const args = { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true };
    const calls = [callTool({ token, name: Tool.VerifySources, args }), callTool({ token, name: Tool.VerifySources, args })];
    const refused = await Promise.race(calls.map(async (call) => toolError(await call)));
    expect(refused).toContain('already running');
    expect(
      toolError(
        await callTool({
          token,
          name: Tool.Remember,
          args: {
            ...BASIC_INTAKE,
            text: `Releases the verifier ${RENDEZVOUS_MARKER}`,
            domain: Domain.Home,
            sensitivity: Sensitivity.Personal,
          },
        }),
      ),
    ).toBeNull();
    const finished = await Promise.all(calls);
    expect(finished.filter((response) => toolError(response) === null)).toHaveLength(1);
  });

  it('refuses a new run once the owner rate is reached', async () => {
    const token = await ownerToken();
    const items = Array.from({ length: VERIFY_SOURCES_RATE_LIMIT }, (_, index) => itemOf({ reference: `bulk-${index}`, box: WORK_BOX }));
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items } }))).toBeNull();
    const args = { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true };
    expect(await verify({ token, args })).toMatchObject({ verified: VERIFY_SOURCES_MAX_COUNT });
    expect(await verify({ token, args })).toMatchObject({ verified: VERIFY_SOURCES_MAX_COUNT });
    expect(toolError(await callTool({ token, name: Tool.VerifySources, args }))).toContain('rate limit');
    expect(await verify({ token, args: { ...args, dryRun: true } })).toMatchObject({ dryRun: true });
  });

  it('says when the window reopens, counted from the oldest run still in it', async () => {
    const token = await ownerToken();
    const items = Array.from({ length: VERIFY_SOURCES_RATE_LIMIT }, (_, index) => itemOf({ reference: `timed-${index}`, box: WORK_BOX }));
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items } }))).toBeNull();
    const args = { maxSources: VERIFY_SOURCES_MAX_COUNT, includeUnrecorded: true };
    await verify({ token, args });
    await verify({ token, args });
    const fiftySecondsAgo = new Date(Date.now() - FIFTY_SECONDS_MILLISECONDS).toISOString();
    await queryBrain({
      owner: primaryOwner(),
      sql: 'UPDATE audit SET happened_at = ? WHERE action = ?',
      params: [fiftySecondsAgo, Tool.VerifySources],
    });
    const refused = toolError(await callTool({ token, name: Tool.VerifySources, args }));
    expect(refused).toMatch(/try again in (9|10) seconds/);
  });

  it('remember from a role limited to a restricted box sends its text to Jev', async () => {
    const owner = await ownerToken();
    const homeVault = { slug: 'home-vault', name: 'Home vault', domain: Domain.Home, sensitivity: Sensitivity.Personal, restricted: true };
    expect(toolError(await callTool({ token: owner, name: Tool.CreateBox, args: homeVault }))).toBeNull();
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Mentor,
      allowedBoxes: [homeVault.slug],
      name: Tool.Remember,
      args: {
        ...BASIC_INTAKE,
        box: homeVault.slug,
        text: 'Painting quote from the contractor',
        domain: Domain.Home,
        sensitivity: Sensitivity.Personal,
      },
    });
    expect(toolError(response)).toBeNull();
    expect(await rowsOf({ sql: 'SELECT COUNT(*) AS answered FROM source_verification WHERE verified_at IS NOT NULL' })).toEqual([
      { answered: 1 },
    ]);
  });

  it('refuses a missing box and a bound above the maximum', async () => {
    const token = await ownerToken();
    expect(toolError(await callTool({ token, name: Tool.VerifySources, args: { maxSources: 1, boxSlug: 'nowhere' } }))).not.toBeNull();
    expect(
      toolError(await callTool({ token, name: Tool.VerifySources, args: { maxSources: VERIFY_SOURCES_MAX_COUNT + 1 } })),
    ).not.toBeNull();
  });
});
