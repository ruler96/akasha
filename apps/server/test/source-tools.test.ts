import { AgentRole, Domain, SearchStrategy, Sensitivity, Tool, type SearchOutcome, type SourcePage } from '@akasha/core';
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
