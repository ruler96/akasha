import { AgentRole, Domain, MediaType, MoveOutcome, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain, withBrain } from './adapters/brain';
import { callProtocol, callTool, listTools, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';

type Result = { requested: string; outcome: MoveOutcome; sourceId: string | null; reason: string | null };
type Moved = { toBox: string; results: Result[] };
type Row = Record<string, unknown>;

const WORK_BOX = 'work-personal';
const VAULT = { slug: 'work-vault', name: 'Work vault', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: true };
const OTHER_VAULT = { slug: 'home-vault', name: 'Home vault', domain: Domain.Home, sensitivity: Sensitivity.Intimate, restricted: true };
const PEOPLE = [
  { canonical: 'Ana Souza', mention: 'Ana' },
  { canonical: 'Bruno Lima', mention: 'Bruno' },
];
const FACT = { subject: 'Ana Souza', predicate: 'role', object: 'product lead', validFrom: '2019-03-04', confidence: 0.9 };
const RELATIONSHIP = {
  from: 'Ana Souza',
  relation: 'works_with',
  to: 'Bruno Lima',
  validFrom: '2019-03-04',
  confidence: 0.8,
  evidence: 'Ana and Bruno ship the roadmap together',
};
const SHA = 'a'.repeat(64);

function itemOf({ reference, box = WORK_BOX, overrides = {} }: { reference: string; box?: string; overrides?: Record<string, unknown> }) {
  return {
    externalReference: reference,
    originalDate: '2019-03-04',
    box,
    sourceType: MediaType.Note,
    title: reference,
    text: `Quarterly planning notes ${reference}`,
    model: 'importer-test',
    ...overrides,
  };
}

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

function rowsOf({ sql, params = [] }: { sql: string; params?: (string | number)[] }): Promise<Row[]> {
  return queryBrain({ owner: primaryOwner(), sql, params });
}

async function createBox({ token, box }: { token: string; box: Record<string, unknown> }): Promise<void> {
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: box }))).toBeNull();
}

async function importItems({ token, items }: { token: string; items: unknown[] }): Promise<Record<string, string>> {
  const response = await callTool({ token, name: Tool.ImportSources, args: { items } });
  expect(toolError(response)).toBeNull();
  const { results } = toolContent(response) as { results: { externalReference: string; sourceId: string }[] };
  return Object.fromEntries(results.map((result) => [result.externalReference, result.sourceId]));
}

async function move({ token, args }: { token: string; args: Record<string, unknown> }): Promise<Moved> {
  const response = await callTool({ token, name: Tool.MoveSources, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Moved;
}

async function boxOf({ sourceId }: { sourceId: string }): Promise<string> {
  const [row] = await rowsOf({
    sql: 'SELECT b.slug AS slug FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.id = ?',
    params: [sourceId],
  });
  return String(row?.slug);
}

async function seed({ token }: { token: string }): Promise<Record<string, string>> {
  await createBox({ token, box: VAULT });
  await withBrain({
    owner: primaryOwner(),
    work: (database) =>
      database.run({
        sql: 'INSERT INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)',
        params: [SHA, 'image/png', 1, '2020-01-01T00:00:00.000Z'],
      }),
  });
  return importItems({
    token,
    items: [
      itemOf({
        reference: 'moving',
        overrides: { people: PEOPLE, facts: [FACT], relationships: [RELATIONSHIP], media: [SHA], verify: true },
      }),
      itemOf({ reference: 'staying', overrides: { people: [PEOPLE[0]], facts: [{ ...FACT, object: 'head of product' }] } }),
    ],
  });
}

describe('move_sources', () => {
  it('is listed for the owner only', async () => {
    expect((await listTools({ token: await ownerToken() })).map((tool) => tool.name)).toContain(Tool.MoveSources);
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      expect((await listTools({ token })).map((tool) => tool.name)).not.toContain(Tool.MoveSources);
      const response = await callProtocol({
        token,
        method: 'tools/call',
        params: { name: Tool.MoveSources, arguments: { sourceIds: ['x'], toBox: VAULT.slug } },
      });
      expect(await response.text()).toContain('not found');
    }
  });

  it('moves a source with every dependent row, keeps ids and links, and copies a shared entity', async () => {
    const token = await ownerToken();
    const ids = await seed({ token });
    const sourceId = ids.moving as string;
    const [vault] = await rowsOf({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [VAULT.slug] });
    const vaultId = Number(vault?.id);
    const entitiesBefore = await rowsOf({ sql: 'SELECT entity_id AS id, name FROM entity_names ORDER BY entity_id, box_id' });
    const result = await move({ token, args: { sourceIds: [sourceId], toBox: VAULT.slug } });
    expect(result.results).toEqual([{ requested: sourceId, outcome: MoveOutcome.Moved, sourceId, reason: null }]);
    expect(await boxOf({ sourceId })).toBe(VAULT.slug);
    expect(await boxOf({ sourceId: ids.staying as string })).toBe(WORK_BOX);
    const tables = ['facts_unified', 'edges_unified', 'evidence_unified', 'enrichment_queue', 'search_index'];
    for (const table of tables) {
      const rows = await rowsOf({
        sql: `SELECT DISTINCT box_id AS boxId, domain, sensitivity FROM ${table} WHERE source_id = ?`,
        params: [sourceId],
      });
      expect(rows, table).toEqual([{ boxId: vaultId, domain: VAULT.domain, sensitivity: VAULT.sensitivity }]);
    }
    expect(await rowsOf({ sql: 'SELECT sha256 FROM source_media WHERE source_id = ?', params: [sourceId] })).toEqual([{ sha256: SHA }]);
    expect(
      await rowsOf({ sql: 'SELECT verified_at IS NOT NULL AS verified FROM source_verification WHERE source_id = ?', params: [sourceId] }),
    ).toEqual([{ verified: 1 }]);
    const entitiesAfter = await rowsOf({
      sql: 'SELECT entity_id AS id, name, box_id AS boxId FROM entity_names ORDER BY entity_id, box_id',
    });
    const bruno = entitiesAfter.find((entity) => entity.name === 'Bruno Lima');
    expect(bruno).toMatchObject({ id: entitiesBefore.find((entity) => entity.name === 'Bruno Lima')?.id, boxId: vaultId });
    const anaRows = entitiesAfter.filter((entity) => entity.name === 'Ana Souza');
    expect(anaRows.map((entity) => entity.boxId).sort()).toEqual(
      [vaultId, Number(anaRows.find((entity) => entity.boxId !== vaultId)?.boxId)].sort(),
    );
    expect(anaRows).toHaveLength(2);
    const stayingFact = await rowsOf({
      sql: 'SELECT e.box_id AS boxId FROM facts_unified f JOIN entity_names e ON e.entity_id = f.subject_entity_id AND e.box_id = f.box_id WHERE f.source_id = ?',
      params: [ids.staying as string],
    });
    expect(stayingFact).toEqual([{ boxId: Number(anaRows.find((entity) => entity.boxId !== vaultId)?.boxId) }]);
    const movedFacts = await rowsOf({
      sql: 'SELECT e.box_id AS boxId FROM facts_unified f JOIN entity_names e ON e.entity_id = f.subject_entity_id AND e.box_id = f.box_id WHERE f.source_id = ?',
      params: [sourceId],
    });
    expect(movedFacts).toEqual([{ boxId: vaultId }]);
    const edge = await rowsOf({
      sql: 'SELECT a.box_id AS fromBox, b.box_id AS toBox FROM edges_unified e JOIN entity_names a ON a.entity_id = e.from_entity_id AND a.box_id = e.box_id JOIN entity_names b ON b.entity_id = e.to_entity_id AND b.box_id = e.box_id WHERE e.source_id = ?',
      params: [sourceId],
    });
    expect(edge).toEqual([{ fromBox: vaultId, toBox: vaultId }]);
    expect(await rowsOf({ sql: 'PRAGMA foreign_key_check' })).toEqual([]);
    expect(await rowsOf({ sql: "SELECT actor, detail FROM audit WHERE action = 'move_sources'" })).toEqual([
      { actor: 'owner', detail: `moved from ${WORK_BOX} to ${VAULT.slug}` },
    ]);
  });

  it('moves out of a restricted box by external reference and audits the lowered protection', async () => {
    const token = await ownerToken();
    await seed({ token });
    await move({ token, args: { externalReferences: ['moving'], toBox: VAULT.slug } });
    const back = await move({ token, args: { externalReferences: ['moving'], toBox: WORK_BOX } });
    expect(back.results[0]).toMatchObject({ outcome: MoveOutcome.Moved });
    const audits = await rowsOf({ sql: "SELECT detail FROM audit WHERE action = 'move_sources' ORDER BY id" });
    expect(audits.map((row) => row.detail)).toEqual([
      `moved from ${WORK_BOX} to ${VAULT.slug}`,
      `moved from ${VAULT.slug} to ${WORK_BOX}; lowered protection`,
    ]);
    const names = await rowsOf({
      sql: "SELECT name, COUNT(*) AS total FROM entity_names WHERE name IN ('Ana Souza', 'Bruno Lima') GROUP BY name ORDER BY name",
    });
    expect(names).toEqual([
      { name: 'Ana Souza', total: 1 },
      { name: 'Bruno Lima', total: 1 },
    ]);
    expect(await rowsOf({ sql: 'PRAGMA foreign_key_check' })).toEqual([]);
  });

  it('moves a superseded version together with the current one', async () => {
    const token = await ownerToken();
    await seed({ token });
    const revised = await importItems({
      token,
      items: [itemOf({ reference: 'moving', overrides: { text: 'Quarterly planning notes, revised' } })],
    });
    await move({ token, args: { sourceIds: [revised.moving as string], toBox: VAULT.slug } });
    expect(
      await rowsOf({
        sql: 'SELECT COUNT(*) AS total FROM sources s JOIN boxes b ON b.id = s.box_id WHERE b.slug = ?',
        params: [VAULT.slug],
      }),
    ).toEqual([{ total: 2 }]);
  });

  it('answers per item: unchanged, not found, ambiguous and collisions', async () => {
    const token = await ownerToken();
    await seed({ token });
    await createBox({ token, box: OTHER_VAULT });
    await importItems({ token, items: [itemOf({ reference: 'staying', box: VAULT.slug, overrides: { text: 'A different note' } })] });
    const result = await move({
      token,
      args: { sourceIds: ['missing'], externalReferences: ['staying'], toBox: WORK_BOX },
    });
    expect(result.results.map((entry) => [entry.requested, entry.outcome])).toEqual([
      ['missing', MoveOutcome.Error],
      ['staying', MoveOutcome.Error],
    ]);
    expect(result.results[1]?.reason).toContain('more than one box');
    const unknownReference = await move({ token, args: { externalReferences: ['never-imported'], toBox: WORK_BOX } });
    expect(unknownReference.results[0]?.reason).toContain('move it by source id');
    const sameBox = await move({ token, args: { externalReferences: ['moving'], toBox: WORK_BOX } });
    expect(sameBox.results[0]).toMatchObject({ outcome: MoveOutcome.Unchanged });
    await importItems({
      token,
      items: [
        itemOf({ reference: 'twin', overrides: { text: 'Same text' } }),
        itemOf({ reference: 'twin-vault', box: VAULT.slug, overrides: { text: 'Same text' } }),
      ],
    });
    const collision = await move({ token, args: { externalReferences: ['twin'], toBox: VAULT.slug } });
    expect(collision.results[0]).toMatchObject({ outcome: MoveOutcome.Error });
    expect(collision.results[0]?.reason).toContain('already holds');
    expect(await rowsOf({ sql: "SELECT COUNT(*) AS total FROM audit WHERE action = 'move_sources'" })).toEqual([{ total: 0 }]);
  });

  it('refuses a missing or archived target and an empty selection', async () => {
    const token = await ownerToken();
    await seed({ token });
    expect(toolError(await callTool({ token, name: Tool.MoveSources, args: { sourceIds: ['x'], toBox: 'nowhere' } }))).toContain(
      'Box not found',
    );
    expect(toolError(await callTool({ token, name: Tool.MoveSources, args: { toBox: VAULT.slug } }))).not.toBeNull();
    expect(
      toolError(await callTool({ token, name: Tool.MoveSources, args: { sourceIds: Array(51).fill('x'), toBox: VAULT.slug } })),
    ).not.toBeNull();
    expect(toolError(await callTool({ token, name: Tool.ArchiveBox, args: { slug: VAULT.slug } }))).toBeNull();
    expect(
      toolError(await callTool({ token, name: Tool.MoveSources, args: { externalReferences: ['moving'], toBox: VAULT.slug } })),
    ).toContain('archived');
  });
});
