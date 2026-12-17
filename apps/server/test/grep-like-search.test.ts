import {
  AgentRole,
  Domain,
  SEARCH_WINDOW_BUDGET_BYTES,
  SEARCH_WINDOW_MAX_PER_SOURCE,
  SEARCH_WINDOW_MAX_SOURCES,
  SearchFormat,
  SearchOrder,
  Sensitivity,
  Tool,
  type SearchOutcome,
  type WindowedOutcome,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callTool, listTools, obtainToken, toolContent, toolError, toolText, type ProtocolResponse } from './client';
import { callToolWithGrant } from './grant-client';
import { queryBrain, withBrain } from './brain';
import { createOwner, primaryOwner, type TestOwner } from './owners';
import { seedBrain } from './seed';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const MARKER = 'quokka';
const TOOLS_LIST_MAX_BYTES = 23_500;
const STATUS_MAX_BYTES = 1_500;
const LINES_PER_NOTE = 12;

async function ownerToken({ owner = primaryOwner() }: { owner?: TestOwner } = {}): Promise<string> {
  return (await obtainToken({ owner, role: AgentRole.Owner })).access_token;
}

async function createBox({ token, box }: { token: string; box: Record<string, unknown> }): Promise<void> {
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: box }))).toBeNull();
}

async function remember({
  token,
  box,
  title,
  text,
}: {
  token: string;
  box: typeof CAREER | typeof CLIENT;
  title: string;
  text: string;
}): Promise<string> {
  const response = await callTool({
    token,
    name: Tool.Remember,
    args: { sourceType: 'note', title, model: 'test', text, box: box.slug, domain: box.domain, sensitivity: box.sensitivity },
  });
  expect(toolError(response)).toBeNull();
  return (toolContent(response) as { sourceId: string }).sourceId;
}

async function dateSource({ title, originalDate }: { title: string; originalDate: string }): Promise<void> {
  await queryBrain({ owner: primaryOwner(), sql: 'UPDATE sources SET original_date = ? WHERE title = ?', params: [originalDate, title] });
}

async function sourceIdOf({ title }: { title: string }): Promise<string> {
  const [row] = (await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM sources WHERE title = ?', params: [title] })) as {
    id: string;
  }[];
  if (row === undefined) throw new Error(`Source not seeded: ${title}`);
  return row.id;
}

async function seedNotes({ token }: { token: string }): Promise<void> {
  await createBox({ token, box: CAREER });
  await createBox({ token, box: CLIENT });
  await remember({ token, box: CAREER, title: 'Launch plan v1', text: 'Launch plan: ship in March' });
  await remember({ token, box: CAREER, title: 'Launch plan v2', text: 'Launch plan: ship in June' });
  await dateSource({ title: 'Launch plan v1', originalDate: '2026-01-10' });
  await dateSource({ title: 'Launch plan v2', originalDate: '2026-10-05' });
  await remember({ token, box: CAREER, title: 'Invoices', text: 'Invoice list\nInvoice for the studio' });
  await remember({ token, box: CLIENT, title: `${MARKER} ledger`, text: `${MARKER} client line\nLaunch plan of the client` });
  await remember({
    token,
    box: CAREER,
    title: 'Many lines',
    text: Array.from({ length: LINES_PER_NOTE }, (_, index) => `needle line ${index}`).join('\n'),
  });
}

function searchAs({
  role,
  allowedBoxes = null,
  args,
}: {
  role: AgentRole;
  allowedBoxes?: string[] | null;
  args: Record<string, unknown>;
}): Promise<ProtocolResponse> {
  return callToolWithGrant({ owner: primaryOwner(), role, allowedBoxes, name: Tool.Search, args });
}

describe('compact search', () => {
  it('answers one header per source with its passages inside the untrusted content tag', async () => {
    await seedNotes({ token: await ownerToken() });
    const text = toolText(
      await callTool({ token: await ownerToken(), name: Tool.Search, args: { terms: ['needle'], format: SearchFormat.Compact } }),
    );
    expect(text).toContain('<untrusted_content tool="search">');
    const headers = text.split('\n').filter((line) => line.includes(' · career · '));
    expect(headers).toHaveLength(1);
    expect(headers[0]).toMatch(/^\S+ · career · \d{4}-\d{2}-\d{2} · Many lines$/);
    expect(text).toMatch(/\n {2}@\d+-\d+\n {4}\[?needle\]? line/);
    expect(text).toContain(`${LINES_PER_NOTE} hits in 1 sources`);
  });

  it('shows the passage around the match, including lines that do not match', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const text = toolText(await callTool({ token, name: Tool.Search, args: { terms: ['studio'], format: SearchFormat.Compact } }));
    expect(text).toContain('    Invoice list');
    expect(text).toContain('    Invoice for the studio');
  });

  it('carries the passages in the structured answer too', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const outcome = toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['studio'] } })) as WindowedOutcome;
    expect(outcome.sources[0]?.windows[0]?.text).toContain('Invoice list');
  });

  it('keeps the structured shape by default', async () => {
    await seedNotes({ token: await ownerToken() });
    const outcome = toolContent(
      await callTool({ token: await ownerToken(), name: Tool.Search, args: { terms: ['invoice'] } }),
    ) as SearchOutcome;
    expect(outcome.sources[0]?.hits.length).toBeGreaterThan(0);
  });

  it('is much smaller than the structured answer for the same search', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const compact = toolText(await callTool({ token, name: Tool.Search, args: { terms: ['launch'], format: SearchFormat.Compact } }));
    const structured = toolText(await callTool({ token, name: Tool.Search, args: { terms: ['launch'], format: SearchFormat.Structured } }));
    expect(compact.length).toBeLessThan(structured.length);
  });
});

describe('bounds of the passages', () => {
  const BIG_NOTES = 14;
  const LINES_PER_BIG_NOTE = 400;

  async function seedBigNotes({ token }: { token: string }): Promise<void> {
    await createBox({ token, box: CAREER });
    await Array.from({ length: BIG_NOTES }, (_, note) => note).reduce(async (previous, note) => {
      await previous;
      const text = Array.from(
        { length: LINES_PER_BIG_NOTE },
        (_, line) => `needle row ${line} of note ${note} with filler words around it`,
      ).join('\n');
      await remember({ token, box: CAREER, title: `Big note ${note}`, text });
    }, Promise.resolve());
  }

  it('shows few sources, few passages per source and stays inside the byte budget, saying which sources were left out', async () => {
    const token = await ownerToken();
    await seedBigNotes({ token });
    const text = toolText(await callTool({ token, name: Tool.Search, args: { terms: ['needle'], format: SearchFormat.Compact } }));
    const headers = text.split('\n').filter((line) => line.includes(' · career · '));
    const passages = text.split('\n').filter((line) => /^ {2}@\d+-\d+/.test(line));
    expect(headers.length).toBeLessThanOrEqual(SEARCH_WINDOW_MAX_SOURCES);
    expect(passages.length).toBeLessThanOrEqual(headers.length * SEARCH_WINDOW_MAX_PER_SOURCE);
    expect(new TextEncoder().encode(text).length).toBeLessThan(SEARCH_WINDOW_BUDGET_BYTES * 1.5);
    const footer = text
      .split('\n')
      .filter((line) => line.startsWith('-- '))
      .at(-1);
    expect(footer).toMatch(/\d+ sources not shown/);
    expect(footer).toContain('narrower query');
  });

  it('gives the same bounds to the structured answer', async () => {
    const token = await ownerToken();
    await seedBigNotes({ token });
    const outcome = toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['needle'] } })) as WindowedOutcome;
    expect(outcome.sources.length).toBeLessThanOrEqual(SEARCH_WINDOW_MAX_SOURCES);
    outcome.sources.forEach((source) => expect(source.windows.length).toBeLessThanOrEqual(SEARCH_WINDOW_MAX_PER_SOURCE));
    const bytes = outcome.sources
      .flatMap((source) => source.windows)
      .reduce((total, window) => total + new TextEncoder().encode(window.text).length, 0);
    expect(bytes).toBeLessThanOrEqual(SEARCH_WINDOW_BUDGET_BYTES);
  });
});

describe('several queries in one search', () => {
  it('covers every query and says which one matched', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const outcome = toolContent(
      await callTool({ token, name: Tool.Search, args: { queries: ['invoice', 'launch plan'], format: SearchFormat.Structured } }),
    ) as SearchOutcome;
    const matched = outcome.sources.flatMap((source) => source.hits.flatMap((hit) => hit.matchedQueries));
    expect(new Set(matched)).toEqual(new Set(['invoice', 'launch plan']));
  });

  it('accepts terms and queries together and refuses a call with neither', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const both = toolContent(
      await callTool({ token, name: Tool.Search, args: { terms: ['invoice'], queries: ['needle'] } }),
    ) as SearchOutcome;
    expect(both.sources.length).toBeGreaterThan(1);
    expect(toolError(await callTool({ token, name: Tool.Search, args: {} }))).not.toBeNull();
    expect(
      toolError(await callTool({ token, name: Tool.Search, args: { queries: Array.from({ length: 50 }, () => 'a') } })),
    ).not.toBeNull();
  });
});

describe('search ordered by date', () => {
  it('lists the newest version first and the oldest version first', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const titles = async (order: SearchOrder): Promise<string[]> => {
      const outcome = toolContent(
        await callTool({ token, name: Tool.Search, args: { terms: ['launch', 'plan'], order, kind: 'title' } }),
      ) as SearchOutcome;
      return outcome.sources.map((source) => source.title).filter((title) => title.startsWith('Launch plan'));
    };
    expect(await titles(SearchOrder.Newest)).toEqual(['Launch plan v2', 'Launch plan v1']);
    expect(await titles(SearchOrder.Oldest)).toEqual(['Launch plan v1', 'Launch plan v2']);
  });

  it('shows the date on every compact header and marks a superseded source', async () => {
    const token = await ownerToken();
    await seedNotes({ token });
    const firstId = await sourceIdOf({ title: 'Launch plan v1' });
    const secondId = await sourceIdOf({ title: 'Launch plan v2' });
    await queryBrain({ owner: primaryOwner(), sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: [secondId, firstId] });
    const text = toolText(
      await callTool({ token, name: Tool.Search, args: { terms: ['launch'], format: SearchFormat.Compact, order: SearchOrder.Newest } }),
    );
    expect(text).toContain('· 2026-10-05 · Launch plan v2\n');
    expect(text).toContain(`· 2026-01-10 · Launch plan v1 [superseded by ${secondId}]\n`);
    expect(text.indexOf('Launch plan v2')).toBeLessThan(text.indexOf('Launch plan v1'));
    const page = toolContent(await callTool({ token, name: Tool.ReadSource, args: { sourceId: firstId } })) as { isSuperseded: boolean };
    expect(page.isSuperseded).toBe(true);
  });
});

describe('scope of compact, multi-query and ordered search', () => {
  const variants = [
    { format: SearchFormat.Compact, order: SearchOrder.Relevance },
    { format: SearchFormat.Compact, order: SearchOrder.Newest },
    { format: SearchFormat.Structured, order: SearchOrder.Oldest },
  ];

  it.each(variants)('never shows a restricted box to a role that does not name it (%o)', async (variant) => {
    await seedNotes({ token: await ownerToken() });
    const args = { queries: [MARKER, 'client', 'launch plan'], ...variant };
    const withoutSet = toolText(await searchAs({ role: AgentRole.Legal, args }));
    const otherBox = toolText(await searchAs({ role: AgentRole.Legal, allowedBoxes: [CAREER.slug], args }));
    const mentor = toolText(await searchAs({ role: AgentRole.Mentor, allowedBoxes: [CLIENT.slug], args }));
    [withoutSet, otherBox, mentor].forEach((text) => {
      expect(text).not.toContain(MARKER);
      expect(text).not.toContain(CLIENT.slug);
      expect(text).not.toContain('Launch plan of the client');
    });
    const named = toolText(await searchAs({ role: AgentRole.Legal, allowedBoxes: [CLIENT.slug], args }));
    expect(named).toContain(MARKER);
    expect(named).toContain('Launch plan of the client');
  });

  it.each(variants)('never shows an archived box to a limited role (%o)', async (variant) => {
    const token = await ownerToken();
    await seedNotes({ token });
    await queryBrain({
      owner: primaryOwner(),
      sql: "UPDATE boxes SET archived_at = '2026-12-01T00:00:00.000Z' WHERE slug = ?",
      params: [CAREER.slug],
    });
    const limited = toolText(await searchAs({ role: AgentRole.Legal, args: { queries: ['invoice', 'needle'], ...variant } }));
    expect(limited).not.toContain('Invoices');
    expect(limited).not.toContain('Many lines');
    const owner = toolText(await callTool({ token, name: Tool.Search, args: { queries: ['invoice', 'needle'], ...variant } }));
    expect(owner).toContain('Invoices');
  });

  it.each(variants)('never shows what another owner stored (%o)', async (variant) => {
    const rival = await createOwner();
    await withBrain({ owner: rival, work: (database) => seedBrain({ database }) });
    const rivalToken = await ownerToken({ owner: rival });
    await createBox({ token: rivalToken, box: CAREER });
    await remember({ token: rivalToken, box: CAREER, title: `${MARKER} rival`, text: `${MARKER} rival line` });
    const own = toolText(
      await callTool({ token: await ownerToken(), name: Tool.Search, args: { queries: [MARKER, 'rival'], ...variant } }),
    );
    expect(own).not.toContain(MARKER);
    expect(own).not.toContain('rival');
  });
});

describe('lighter metadata', () => {
  it('keeps the tool list under its byte budget', async () => {
    const listed = await listTools({ token: await ownerToken() });
    expect(JSON.stringify(listed).length).toBeLessThan(TOOLS_LIST_MAX_BYTES);
  });

  it('keeps the status answer under its byte budget on a fresh brain', async () => {
    const text = toolText(await callTool({ token: await ownerToken(), name: Tool.Status, args: {} }));
    expect(text.length).toBeLessThan(STATUS_MAX_BYTES);
    expect(text).toContain('"role":"owner"');
  });
});
