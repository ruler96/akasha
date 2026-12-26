import { AgentRole, Domain, EnrichmentStatus, MediaType, Sensitivity, Tool } from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { ENRICHMENT_HINT_MAX_COUNT, BRIEF_SOURCES_PER_BOX } from '../src/harness-constants';
import { queryBrain } from './adapters/brain';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';

type Row = Record<string, unknown>;
type Hinted = { enrichmentHints: string[] };
type Brief = {
  openCommitments: unknown[];
  recentFacts: unknown[];
  recentSources: { box: string; title: string; occurredAt: string | null }[];
  boxes: { box: string; sources: number; facts: number }[];
  pending: { enrichment: number; proposedFacts: number; proposedRelationships: number };
  enrichment: string | null;
  truncated: boolean;
};
type Search = Hinted & { sources: { sourceId: string; title: string }[] };

const WORK_BOX = 'work-personal';
const VAULT = { slug: 'work-vault', name: 'Work vault', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: true };
const HINT_TEXT = 'Enrichment hint';
const HINT_PREFIX = 'enrichment: pending, call submit_enrichment for itemId ';
const SECRET_TITLE = 'Vault only note';

async function tokenOf({ role }: { role: AgentRole }): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role })).access_token;
}

function itemOf({ title, text, box = WORK_BOX }: { title: string; text: string; box?: string }): Record<string, unknown> {
  return {
    externalReference: `notion:${title}`,
    originalDate: '2019-03-04',
    box,
    sourceType: MediaType.Note,
    title,
    text,
    model: 'importer-test',
  };
}

async function importItems({ items }: { items: Record<string, unknown>[] }): Promise<void> {
  const token = await tokenOf({ role: AgentRole.Owner });
  expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items } }))).toBeNull();
}

async function createVault(): Promise<void> {
  const token = await tokenOf({ role: AgentRole.Owner });
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: VAULT }))).toBeNull();
}

function queueRowsOf({ title }: { title: string }): Promise<Row[]> {
  return queryBrain({
    owner: primaryOwner(),
    sql: `SELECT q.source_id AS itemId, q.status AS status FROM enrichment_queue q JOIN sources s ON s.id = q.source_id WHERE s.title = ?`,
    params: [title],
  });
}

beforeEach(async () => {
  await createVault();
  await importItems({ items: [itemOf({ title: SECRET_TITLE, text: 'vaulted hint text', box: VAULT.slug })] });
});

describe('an import that carries no facts waits in the enrichment queue', () => {
  it('queues the source as pending and keeps it queued', async () => {
    await importItems({ items: [itemOf({ title: 'Queued roadmap', text: 'Roadmap notes with nothing classified yet' })] });
    expect(await queueRowsOf({ title: 'Queued roadmap' })).toEqual([expect.objectContaining({ status: EnrichmentStatus.Pending })]);
    const pending = toolContent(
      await callTool({ token: await tokenOf({ role: AgentRole.Owner }), name: Tool.PendingEnrichment, args: {} }),
    );
    expect(JSON.stringify(pending)).toContain('Roadmap notes with nothing classified yet');
  });

  it('marks the queue item done when the import carries facts', async () => {
    await importItems({
      items: [
        {
          ...itemOf({ title: 'Classified note', text: 'Ana leads the product team' }),
          facts: [{ subject: 'Ana', predicate: 'role', object: 'product lead', validFrom: '2019-03-04', confidence: 0.9 }],
          people: [{ canonical: 'Ana', mention: 'Ana' }],
        },
      ],
    });
    expect(await queueRowsOf({ title: 'Classified note' })).toEqual([expect.objectContaining({ status: EnrichmentStatus.Done })]);
  });
});

describe('reads hint the client AI to enrich the sources it reads that are still queued', () => {
  const SEARCH_WORD = 'quarterlyhint';

  it('adds one hint per queued source to search, bounded by the hint constant', async () => {
    const items = Array.from({ length: ENRICHMENT_HINT_MAX_COUNT + 2 }, (_, index) =>
      itemOf({ title: `${HINT_TEXT} ${index}`, text: `${SEARCH_WORD} note number ${index}` }),
    );
    await importItems({ items });
    const search = toolContent(
      await callTool({ token: await tokenOf({ role: AgentRole.Mentor }), name: Tool.Search, args: { terms: [SEARCH_WORD] } }),
    ) as Search;
    expect(search.enrichmentHints).toHaveLength(ENRICHMENT_HINT_MAX_COUNT);
    const hintedIds = search.enrichmentHints.map((hint) => hint.slice(HINT_PREFIX.length));
    expect(hintedIds).toEqual(search.sources.map((source) => source.sourceId).filter((sourceId) => hintedIds.includes(sourceId)));
  });

  it('adds the hint to read_source and read_sources and never for a source in a restricted box the connection cannot reach', async () => {
    const owner = await tokenOf({ role: AgentRole.Owner });
    const ownerSearch = toolContent(await callTool({ token: owner, name: Tool.Search, args: { terms: ['vaulted'] } })) as Search;
    const vaulted = ownerSearch.sources.find((source) => source.title === SECRET_TITLE);
    if (vaulted === undefined) throw new Error('Vault source not found for the owner');
    const read = toolContent(
      await callTool({ token: owner, name: Tool.ReadSource, args: { sourceId: vaulted.sourceId, query: 'vaulted' } }),
    ) as Hinted;
    expect(read.enrichmentHints).toEqual([expect.stringMatching(new RegExp(`^${HINT_PREFIX}`))]);
    const mentor = await tokenOf({ role: AgentRole.Mentor });
    const hidden = toolContent(await callTool({ token: mentor, name: Tool.Search, args: { terms: ['vaulted'] } })) as Search;
    expect(JSON.stringify(hidden)).not.toContain(vaulted.sourceId);
    const readMany = toolContent(
      await callTool({ token: mentor, name: Tool.ReadSources, args: { sourceIds: [vaulted.sourceId], query: 'vaulted' } }),
    ) as { sources: { error?: string }[]; enrichmentHints: string[] };
    expect(readMany.sources[0]?.error).toBe('Source not found');
    expect(readMany.enrichmentHints).toEqual([]);
  });
});

describe('brief is useful before any fact exists', () => {
  it('shows the most recent sources per visible box, the counts and one line about enrichment', async () => {
    const items = Array.from({ length: BRIEF_SOURCES_PER_BOX + 1 }, (_, index) =>
      itemOf({ title: `Brief source ${index}`, text: `brief body number ${index}` }),
    );
    await importItems({ items });
    const brief = toolContent(await callTool({ token: await tokenOf({ role: AgentRole.Mentor }), name: Tool.Brief, args: {} })) as Brief;
    const workSources = brief.recentSources.filter((source) => source.box === WORK_BOX);
    expect(workSources).toHaveLength(BRIEF_SOURCES_PER_BOX);
    expect(workSources.every((source) => source.title.startsWith('Brief source'))).toBe(true);
    expect(workSources[0]).toMatchObject({ box: WORK_BOX, occurredAt: '2019-03-04' });
    expect(brief.boxes.find((box) => box.box === WORK_BOX)?.sources).toBeGreaterThanOrEqual(BRIEF_SOURCES_PER_BOX + 1);
    expect(brief.pending.enrichment).toBeGreaterThanOrEqual(BRIEF_SOURCES_PER_BOX + 1);
    expect(brief.enrichment).toContain(Tool.SubmitEnrichment);
  });

  it('never lists the titles of restricted boxes to a connection that cannot reach them', async () => {
    const brief = toolContent(await callTool({ token: await tokenOf({ role: AgentRole.Mentor }), name: Tool.Brief, args: {} })) as Brief;
    expect(JSON.stringify(brief.recentSources)).not.toContain(SECRET_TITLE);
    expect(brief.boxes.map((box) => box.box)).not.toContain(VAULT.slug);
  });
});
