import {
  AgentRole,
  Domain,
  READ_SOURCES_MAX_COUNT,
  SearchStrategy,
  Sensitivity,
  Tool,
  type SearchOutcome,
  type SearchOutcomeWithPassages,
  type SourcePage,
  type SourcePassages,
  type SourceReading,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { SOURCE_NOT_FOUND_MESSAGE } from '../src/constants';
import { queryBrain, withBrain } from './brain';
import { callTool, obtainToken, sourcesOf, toolContent, toolError, toolText, type ProtocolResponse } from './client';
import { callToolWithGrant } from './grant-client';
import { createOwner, primaryOwner } from './owners';
import { SOURCES, seedBrain } from './seed';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const CAREER_TEXT = 'Budget memo for the roadmap\nPending: send the roadmap to Marta\nPending: book the review room';
const CLIENT_TEXT = 'Alpha kickoff memo\nPending: renew the alpha contract';
const SMALL_PAGE = 30;
const PAGE_CHARACTERS = 20_000;
const LONG_TEXT = Array.from({ length: 800 }, (_, index) =>
  index === 700 ? 'The vendor budget renews on the first of March' : `Filler line number ${index} about nothing`,
).join('\n');

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function createBox({ token, box }: { token: string; box: Record<string, unknown> }): Promise<void> {
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: box }))).toBeNull();
}

async function remember({ token, slug, text }: { token: string; slug: string; text: string }): Promise<string> {
  const box = slug === CLIENT.slug ? CLIENT : CAREER;
  const response = await callTool({
    token,
    name: Tool.Remember,
    args: {
      sourceType: 'note',
      title: `Memo of ${slug}`,
      model: 'test',
      text,
      box: slug,
      domain: box.domain,
      sensitivity: box.sensitivity,
    },
  });
  expect(toolError(response)).toBeNull();
  return (toolContent(response) as { sourceId: string }).sourceId;
}

async function seedBoxes(): Promise<{ careerId: string; clientId: string }> {
  const token = await ownerToken();
  await createBox({ token, box: CAREER });
  await createBox({ token, box: CLIENT });
  return {
    careerId: await remember({ token, slug: CAREER.slug, text: CAREER_TEXT }),
    clientId: await remember({ token, slug: CLIENT.slug, text: CLIENT_TEXT }),
  };
}

function asGrant({
  role,
  allowedBoxes,
  name,
  args,
}: {
  role: AgentRole;
  allowedBoxes: string[] | null;
  name: string;
  args: Record<string, unknown>;
}): Promise<ProtocolResponse> {
  return callToolWithGrant({ owner: primaryOwner(), role, allowedBoxes, name, args });
}

async function readAs({
  role,
  sourceId,
  offset,
  limit,
}: {
  role: AgentRole;
  sourceId: string;
  offset?: number;
  limit?: number;
}): Promise<ProtocolResponse> {
  const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
  return callTool({ token, name: Tool.ReadSource, args: { sourceId, offset, limit } });
}

describe('read_source', () => {
  it('returns the details and the whole stored text inside the untrusted content tag', async () => {
    const response = await readAs({ role: AgentRole.Mentor, sourceId: SOURCES.rafaelWork.id });
    expect(toolText(response)).toContain('<untrusted_content tool="read_source">');
    expect(toolContent(response)).toMatchObject({
      sourceId: SOURCES.rafaelWork.id,
      title: SOURCES.rafaelWork.id,
      box: 'work-personal',
      text: SOURCES.rafaelWork.text,
      offset: 0,
      length: SOURCES.rafaelWork.text.length,
      nextOffset: null,
      media: [],
    });
  });

  it('pages by character window and continues with the next offset', async () => {
    const { careerId } = await seedBoxes();
    const first = toolContent(await readAs({ role: AgentRole.Owner, sourceId: careerId, limit: SMALL_PAGE })) as SourcePage;
    const second = toolContent(
      await readAs({ role: AgentRole.Owner, sourceId: careerId, offset: SMALL_PAGE, limit: SMALL_PAGE }),
    ) as SourcePage;
    expect(first).toMatchObject({ text: CAREER_TEXT.slice(0, SMALL_PAGE), nextOffset: SMALL_PAGE });
    expect(second.text).toBe(CAREER_TEXT.slice(SMALL_PAGE, SMALL_PAGE * 2));
  });

  it('refuses a page larger than the bound', async () => {
    const response = await readAs({ role: AgentRole.Owner, sourceId: SOURCES.rafaelWork.id, limit: 1_000_000 });
    expect(response.result?.isError).toBe(true);
  });

  it('answers a source outside the role like an unknown id', async () => {
    const unknown = await readAs({ role: AgentRole.Mentor, sourceId: 'source-unknown' });
    const secret = await readAs({ role: AgentRole.Mentor, sourceId: SOURCES.carlaLegal.id });
    expect(toolError(unknown)).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(toolText(secret)).toBe(toolText(unknown));
    expect(toolText(await readAs({ role: AgentRole.Legal, sourceId: SOURCES.carlaLegal.id }))).toContain(SOURCES.carlaLegal.text);
  });

  it('honours the restricted box and the grant box selection', async () => {
    const { careerId, clientId } = await seedBoxes();
    const read = ({ role, allowedBoxes, sourceId }: { role: AgentRole; allowedBoxes: string[] | null; sourceId: string }) =>
      asGrant({ role, allowedBoxes, name: Tool.ReadSource, args: { sourceId } }).then((response) => toolError(response));
    expect(await read({ role: AgentRole.Legal, allowedBoxes: null, sourceId: clientId })).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(await read({ role: AgentRole.Legal, allowedBoxes: [CAREER.slug], sourceId: clientId })).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(await read({ role: AgentRole.Legal, allowedBoxes: [CLIENT.slug], sourceId: careerId })).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(await read({ role: AgentRole.Mentor, allowedBoxes: [CLIENT.slug], sourceId: clientId })).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(await read({ role: AgentRole.Owner, allowedBoxes: [], sourceId: careerId })).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(await read({ role: AgentRole.Legal, allowedBoxes: [CLIENT.slug], sourceId: clientId })).toBeNull();
    expect(await read({ role: AgentRole.Owner, allowedBoxes: null, sourceId: clientId })).toBeNull();
  });

  it('never reads the source of another owner by its id', async () => {
    const rival = await createOwner();
    await withBrain({ owner: rival, work: (database) => seedBrain({ database }) });
    const rivalToken = (await obtainToken({ owner: rival, role: AgentRole.Owner })).access_token;
    const rivalSourceId = (await seedBoxesFor({ token: rivalToken })).careerId;
    const response = await readAs({ role: AgentRole.Owner, sourceId: rivalSourceId });
    expect(toolError(response)).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(toolText(response)).not.toContain('Budget memo');
  });

  it('is audited by count without the id or the text', async () => {
    await readAs({ role: AgentRole.Mentor, sourceId: SOURCES.rafaelWork.id });
    await readAs({ role: AgentRole.Mentor, sourceId: 'source-unknown' });
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT tool, count FROM read_audit WHERE tool = 'read_source' ORDER BY id DESC LIMIT 2",
      params: [],
    });
    expect(rows).toEqual([
      { tool: Tool.ReadSource, count: 0 },
      { tool: Tool.ReadSource, count: 1 },
    ]);
    const everything = JSON.stringify(await queryBrain({ owner: primaryOwner(), sql: 'SELECT * FROM read_audit', params: [] }));
    expect(everything).not.toContain(SOURCES.rafaelWork.id);
  });
});

type ReadingResponse = { terms: string[]; sources: ({ sourceId: string; error: string } | SourceReading)[] };

async function readSourcesAs({
  role,
  allowedBoxes = null,
  sourceIds,
  query,
}: {
  role: AgentRole;
  allowedBoxes?: string[] | null;
  sourceIds: string[];
  query: string | string[];
}): Promise<ProtocolResponse> {
  return asGrant({ role, allowedBoxes, name: Tool.ReadSources, args: { sourceIds, query } });
}

describe('read_source guided by a query', () => {
  it('finds the passage past the first page of a long source and keeps the page output without a query', async () => {
    const token = await ownerToken();
    await createBox({ token, box: CAREER });
    const sourceId = await remember({ token, slug: CAREER.slug, text: LONG_TEXT });
    const plain = toolContent(await callTool({ token, name: Tool.ReadSource, args: { sourceId } })) as SourcePage;
    expect(plain.text).not.toContain('vendor');
    expect(plain.nextOffset).toBe(PAGE_CHARACTERS);
    const guided = toolContent(
      await callTool({ token, name: Tool.ReadSource, args: { sourceId, query: 'vendor budget renews' } }),
    ) as SourcePassages;
    expect(toolText(await callTool({ token, name: Tool.ReadSource, args: { sourceId, query: 'vendor' } }))).toContain(
      '<untrusted_content tool="read_source">',
    );
    expect(guided).toMatchObject({ sourceId, length: LONG_TEXT.length, box: CAREER.slug });
    const [passage] = guided.passages;
    expect(passage?.text).toContain('vendor budget renews');
    expect(passage?.offset).toBeGreaterThan(PAGE_CHARACTERS);
  });

  it('accepts the terms as a list, refuses an empty query and answers an invisible source like an unknown one', async () => {
    const { careerId, clientId } = await seedBoxes();
    const token = await ownerToken();
    const listed = toolContent(
      await callTool({ token, name: Tool.ReadSource, args: { sourceId: careerId, query: ['roadmap', 'Marta'] } }),
    ) as SourcePassages;
    expect(listed.matchCount).toBeGreaterThan(0);
    expect((await callTool({ token, name: Tool.ReadSource, args: { sourceId: careerId, query: 'a de o' } })).result?.isError).toBe(true);
    const unknown = await asGrant({
      role: AgentRole.Mentor,
      allowedBoxes: null,
      name: Tool.ReadSource,
      args: { sourceId: 'source-unknown', query: 'alpha' },
    });
    const hidden = await asGrant({
      role: AgentRole.Mentor,
      allowedBoxes: null,
      name: Tool.ReadSource,
      args: { sourceId: clientId, query: 'alpha' },
    });
    expect(toolError(hidden)).toBe(SOURCE_NOT_FOUND_MESSAGE);
    expect(toolText(hidden)).toBe(toolText(unknown));
  });

  it('is audited by count without the id, the query or the text', async () => {
    const { careerId } = await seedBoxes();
    const token = await ownerToken();
    await callTool({ token, name: Tool.ReadSource, args: { sourceId: careerId, query: 'roadmap' } });
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT tool, count FROM read_audit WHERE tool = 'read_source' ORDER BY id DESC LIMIT 1",
      params: [],
    });
    expect(rows).toEqual([{ tool: Tool.ReadSource, count: 1 }]);
    const everything = JSON.stringify(await queryBrain({ owner: primaryOwner(), sql: 'SELECT * FROM read_audit', params: [] }));
    expect(everything).not.toContain('roadmap');
  });
});

describe('read_sources', () => {
  it('returns the passages of several sources with title, box, date and the superseded mark inside the untrusted tag', async () => {
    const { careerId } = await seedBoxes();
    const token = await ownerToken();
    const longId = await remember({ token, slug: CAREER.slug, text: LONG_TEXT });
    const response = await readSourcesAs({ role: AgentRole.Owner, sourceIds: [careerId, longId], query: 'roadmap vendor' });
    expect(toolText(response)).toContain('<untrusted_content tool="read_sources">');
    const { sources } = toolContent(response) as ReadingResponse;
    expect(sources.map((source) => source.sourceId)).toEqual([careerId, longId]);
    expect(sources[0]).toMatchObject({ title: `Memo of ${CAREER.slug}`, box: CAREER.slug, supersededBy: null });
    expect(sources[1]).toMatchObject({ length: LONG_TEXT.length, matchCount: 1 });
    expect(toolText(response)).toContain('vendor budget renews');
  });

  it('answers unknown and invisible sources with the same not-found entry and never the text', async () => {
    const { careerId, clientId } = await seedBoxes();
    const scenarios = [
      { role: AgentRole.Legal, allowedBoxes: null },
      { role: AgentRole.Legal, allowedBoxes: [CAREER.slug] },
      { role: AgentRole.Mentor, allowedBoxes: [CLIENT.slug] },
      { role: AgentRole.Owner, allowedBoxes: [] },
    ];
    const answers = await Promise.all(
      scenarios.map(async ({ role, allowedBoxes }) => {
        const hidden = await readSourcesAs({ role, allowedBoxes, sourceIds: [clientId], query: 'alpha renew' });
        const unknown = await readSourcesAs({ role, allowedBoxes, sourceIds: ['source-unknown'], query: 'alpha renew' });
        return { hidden: toolContent(hidden) as ReadingResponse, unknown: toolContent(unknown) as ReadingResponse, text: toolText(hidden) };
      }),
    );
    answers.forEach(({ hidden, unknown, text }) => {
      expect(hidden.sources).toEqual([{ sourceId: clientId, error: SOURCE_NOT_FOUND_MESSAGE }]);
      expect(unknown.sources).toEqual([{ sourceId: 'source-unknown', error: SOURCE_NOT_FOUND_MESSAGE }]);
      expect(text).not.toContain('kickoff');
    });
    const naming = await readSourcesAs({
      role: AgentRole.Legal,
      allowedBoxes: [CLIENT.slug],
      sourceIds: [clientId, careerId],
      query: 'alpha renew roadmap',
    });
    const { sources } = toolContent(naming) as ReadingResponse;
    expect(sources).toEqual([
      expect.objectContaining({ sourceId: clientId, box: CLIENT.slug }),
      { sourceId: careerId, error: SOURCE_NOT_FOUND_MESSAGE },
    ]);
  });

  it('keeps the same sources hidden from the restricted box when the role names no box and from another owner', async () => {
    const { clientId } = await seedBoxes();
    const rival = await createOwner();
    const rivalToken = (await obtainToken({ owner: rival, role: AgentRole.Owner })).access_token;
    const rivalResponse = await callTool({ token: rivalToken, name: Tool.ReadSources, args: { sourceIds: [clientId], query: 'alpha' } });
    expect(toolContent(rivalResponse)).toMatchObject({ sources: [{ sourceId: clientId, error: SOURCE_NOT_FOUND_MESSAGE }] });
    expect(toolText(rivalResponse)).not.toContain('kickoff');
  });

  it('bounds the number of ids, needs a query and bounds the answer in bytes with an explicit left-out footer', async () => {
    const token = await ownerToken();
    await createBox({ token, box: CAREER });
    const tooMany = Array.from({ length: READ_SOURCES_MAX_COUNT + 1 }, (_, index) => `source-${index}`);
    expect((await callTool({ token, name: Tool.ReadSources, args: { sourceIds: tooMany, query: 'alpha' } })).result?.isError).toBe(true);
    expect((await callTool({ token, name: Tool.ReadSources, args: { sourceIds: ['source-1'] } })).result?.isError).toBe(true);
    expect((await callTool({ token, name: Tool.ReadSources, args: { sourceIds: [], query: 'alpha' } })).result?.isError).toBe(true);
    const dense = Array.from({ length: 800 }, (_, index) => `Zeta marker ${index} appears on this line`).join('\n');
    const denseId = await remember({ token, slug: CAREER.slug, text: dense });
    const response = await callTool({ token, name: Tool.ReadSources, args: { sourceIds: [denseId], query: 'zeta' } });
    const { sources } = toolContent(response) as ReadingResponse;
    const [source] = sources as SourceReading[];
    expect(source?.passagesLeftOut).toBeGreaterThan(0);
    expect(source?.otherMatchOffsets.length).toBeGreaterThan(0);
  });

  it('is audited by the number of sources read, without ids or the query', async () => {
    const { careerId, clientId } = await seedBoxes();
    await readSourcesAs({ role: AgentRole.Mentor, sourceIds: [careerId, clientId, 'source-unknown'], query: 'roadmap' });
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT tool, count FROM read_audit WHERE tool = 'read_sources'",
      params: [],
    });
    expect(rows).toEqual([{ tool: Tool.ReadSources, count: 1 }]);
    const everything = JSON.stringify(await queryBrain({ owner: primaryOwner(), sql: 'SELECT * FROM read_audit', params: [] }));
    expect(everything).not.toContain(careerId);
    expect(everything).not.toContain('roadmap');
  });
});

describe('search grouped by source', () => {
  it('returns sources with title, box, dates, score and matching lines whose position reads back through read_source', async () => {
    const { careerId } = await seedBoxes();
    const token = await ownerToken();
    const outcome = toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['pending'] } })) as SearchOutcome;
    const source = outcome.sources.find((candidate) => candidate.sourceId === careerId);
    expect(source).toMatchObject({ title: `Memo of ${CAREER.slug}`, box: CAREER.slug, originalDate: null });
    expect(source?.score).toBeGreaterThan(0);
    if (source === undefined) throw new Error('Source missing from the search');
    const positions = source.hits.map((hit) => hit.position).sort();
    expect(positions).toEqual([CAREER_TEXT.indexOf('Pending: send'), CAREER_TEXT.indexOf('Pending: book')].sort());
    const [firstPosition] = positions;
    const page = toolContent(
      await callTool({ token, name: Tool.ReadSource, args: { sourceId: careerId, offset: firstPosition, limit: 7 } }),
    ) as SourcePage;
    expect(page.text).toBe('Pending');
  });

  it('carries the matching passages of the first sources in the same call', async () => {
    const { careerId } = await seedBoxes();
    const token = await ownerToken();
    const outcome = toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['pending'] } })) as SearchOutcomeWithPassages;
    const source = outcome.sources.find((candidate) => candidate.sourceId === careerId);
    expect(source?.passages?.passages.map((passage) => passage.text).join('')).toContain('Pending: send');
  });

  it('finds a source by title and marks the fallback strategy', async () => {
    await seedBoxes();
    const token = await ownerToken();
    const byTitle = toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['memo', 'client-alpha'] } })) as SearchOutcome;
    expect(byTitle.strategy).toBe(SearchStrategy.AnyTermPrefix);
    expect(byTitle.sources.length).toBeGreaterThan(0);
    const strict = toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['rafael'] } })) as SearchOutcome;
    expect(sourcesOf({ content: strict }).length).toBeGreaterThan(0);
  });

  it('does not leak the restricted box through snippets, titles or box slugs', async () => {
    await seedBoxes();
    const response = await asGrant({
      role: AgentRole.Legal,
      allowedBoxes: null,
      name: Tool.Search,
      args: { terms: ['alpha', 'renew', 'kickoff'] },
    });
    expect(toolText(response)).not.toContain('client-alpha');
    expect(toolText(response)).not.toContain('kickoff');
    const named = await asGrant({ role: AgentRole.Legal, allowedBoxes: [CLIENT.slug], name: Tool.Search, args: { terms: ['kickoff'] } });
    expect(toolText(named)).toContain('[kickoff]');
  });
});

async function seedBoxesFor({ token }: { token: string }): Promise<{ careerId: string }> {
  await createBox({ token, box: CAREER });
  return { careerId: await remember({ token, slug: CAREER.slug, text: CAREER_TEXT }) };
}
