import { AgentRole, MediaType, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain } from './adapters/brain';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';
import { SOURCES } from './seed';

type Accepted = { sources: number; facts: number; relationships: number; accepted: boolean };
type Imported = { results: { sourceId: string }[] };
type Row = Record<string, unknown>;

const PEOPLE = [
  { canonical: 'Ana Souza', mention: 'Ana' },
  { canonical: 'Bruno Lima', mention: 'Bruno' },
];
const WORK_BOX = 'work-personal';

function itemOf({ reference, text, day }: { reference: string; text: string; day: string }): Record<string, unknown> {
  return {
    externalReference: reference,
    originalDate: '2020-01-01',
    box: WORK_BOX,
    sourceType: MediaType.Note,
    title: reference,
    text,
    model: 'importer-test',
    people: PEOPLE,
    facts: [{ subject: 'Ana Souza', predicate: 'topic', object: text, validFrom: '2020-01-01', confidence: 0.9 }],
    relationships: [
      {
        from: 'Ana Souza',
        relation: 'works_with',
        to: 'Bruno Lima',
        validFrom: day,
        confidence: 0.8,
        evidence: `Ana and Bruno, as in ${text}`,
      },
    ],
  };
}

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function importPlan({ token }: { token: string }): Promise<string[]> {
  const items = [
    itemOf({ reference: 'notion:a', text: 'first notion page', day: '2020-01-01' }),
    itemOf({ reference: 'notion:b', text: 'second notion page', day: '2020-01-02' }),
    itemOf({ reference: 'drive:c', text: 'third drive file', day: '2020-01-03' }),
  ];
  const response = await callTool({ token, name: Tool.ImportSources, args: { items } });
  expect(toolError(response)).toBeNull();
  return (toolContent(response) as Imported).results.map((result) => result.sourceId);
}

function statusesOf({ table }: { table: string }): Promise<Row[]> {
  return queryBrain({
    owner: primaryOwner(),
    sql: `SELECT s.external_reference AS reference, t.status FROM ${table} t JOIN sources s ON s.id = t.source_id WHERE s.external_reference IS NOT NULL ORDER BY t.id`,
    params: [],
  });
}

async function accept({ token, args }: { token: string; args: Record<string, unknown> }): Promise<Accepted> {
  const response = await callTool({ token, name: Tool.AcceptFacts, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Accepted;
}

describe('accept_facts', () => {
  it('accepts only the sources that match the prefix, facts and relationships alike', async () => {
    const token = await ownerToken();
    await importPlan({ token });
    const result = await accept({ token, args: { externalReferencePrefix: 'notion:' } });
    expect(result).toEqual({ sources: 2, facts: 2, relationships: 2, accepted: true });
    expect(await statusesOf({ table: 'facts_unified' })).toEqual([
      { reference: 'notion:a', status: 'accepted' },
      { reference: 'notion:b', status: 'accepted' },
      { reference: 'drive:c', status: 'proposed' },
    ]);
    expect(await statusesOf({ table: 'edges_unified' })).toEqual([
      { reference: 'notion:a', status: 'accepted' },
      { reference: 'notion:b', status: 'accepted' },
      { reference: 'drive:c', status: 'proposed' },
    ]);
  });

  it('accepts the listed source ids and nothing else, and leaves seeded proposals of other sources alone', async () => {
    const token = await ownerToken();
    const [first] = await importPlan({ token });
    if (first === undefined) throw new Error('Nothing imported');
    await queryBrain({
      owner: primaryOwner(),
      sql: "UPDATE facts_unified SET status = 'proposed' WHERE source_id = ?",
      params: [SOURCES.rafaelWork.id],
    });
    const result = await accept({ token, args: { sourceIds: [first] } });
    expect(result).toMatchObject({ sources: 1, facts: 1, accepted: true });
    expect(
      await queryBrain({ owner: primaryOwner(), sql: "SELECT COUNT(*) AS total FROM facts_unified WHERE status = 'proposed'", params: [] }),
    ).toEqual([{ total: 3 }]);
  });

  it('counts without changing anything on a dry run, and audits every source it accepts', async () => {
    const token = await ownerToken();
    await importPlan({ token });
    const dry = await accept({ token, args: { externalReferencePrefix: 'notion:', dryRun: true } });
    expect(dry).toEqual({ sources: 2, facts: 2, relationships: 2, accepted: false });
    expect(await statusesOf({ table: 'facts_unified' })).toEqual([
      { reference: 'notion:a', status: 'proposed' },
      { reference: 'notion:b', status: 'proposed' },
      { reference: 'drive:c', status: 'proposed' },
    ]);
    await accept({ token, args: { externalReferencePrefix: 'notion:' } });
    const audit = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT actor, detail FROM audit WHERE action = 'accept_facts' ORDER BY id",
      params: [],
    });
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({ actor: 'owner' });
  });

  it('refuses a call without a selection and is idempotent', async () => {
    const token = await ownerToken();
    await importPlan({ token });
    expect(toolError(await callTool({ token, name: Tool.AcceptFacts, args: {} }))).toBe('Pass sourceIds or externalReferencePrefix');
    await accept({ token, args: { externalReferencePrefix: 'drive:' } });
    expect(await accept({ token, args: { externalReferencePrefix: 'drive:' } })).toEqual({
      sources: 0,
      facts: 0,
      relationships: 0,
      accepted: true,
    });
  });

  it('matches the prefix literally, with no wildcard', async () => {
    const token = await ownerToken();
    await importPlan({ token });
    expect(await accept({ token, args: { externalReferencePrefix: '%', dryRun: true } })).toMatchObject({ sources: 0 });
    expect(await accept({ token, args: { externalReferencePrefix: 'notion_', dryRun: true } })).toMatchObject({ sources: 0 });
  });
});

describe('submit_enrichment with relationships', () => {
  it('stores a proposed relationship between entities of the item box', async () => {
    const token = await ownerToken();
    const response = await callTool({
      token,
      name: Tool.SubmitEnrichment,
      args: {
        itemId: SOURCES.rafaelWork.id,
        model: 'grok-test',
        classification: {
          facts: [],
          relationships: [
            {
              from: 'Mapa Criativo Ltda',
              relation: 'client_of',
              to: 'Vento Sul Logistics Ltda',
              validFrom: '2025-01-01',
              confidence: 0.9,
              evidence: 'Mapa Criativo buys from Vento Sul',
            },
          ],
        },
      },
    });
    expect(toolError(response)).toBeNull();
    expect(
      await queryBrain({
        owner: primaryOwner(),
        sql: 'SELECT relation, status, origin_model AS model, source_id AS sourceId FROM edges_unified',
        params: [],
      }),
    ).toEqual([{ relation: 'client_of', status: 'proposed', model: 'grok-test', sourceId: SOURCES.rafaelWork.id }]);
  });

  it('refuses a relationship whose endpoint is not an entity of the box', async () => {
    const response = await callTool({
      token: await ownerToken(),
      name: Tool.SubmitEnrichment,
      args: {
        itemId: SOURCES.rafaelWork.id,
        model: 'grok-test',
        classification: {
          facts: [],
          relationships: [
            {
              from: 'Mapa Criativo Ltda',
              relation: 'knows',
              to: 'Nobody Known',
              validFrom: '2025-01-01',
              confidence: 0.5,
              evidence: 'Mapa knows somebody',
            },
          ],
        },
      },
    });
    expect(toolError(response)).toContain('Relationship endpoint without entity');
    expect(await queryBrain({ owner: primaryOwner(), sql: 'SELECT COUNT(*) AS total FROM edges_unified', params: [] })).toEqual([
      { total: 0 },
    ]);
  });
});
