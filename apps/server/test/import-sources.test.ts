import {
  AgentRole,
  Divergence,
  Domain,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  IMPORT_BATCH_MAX_BYTES,
  IMPORT_BATCH_MAX_ITEMS,
  ImportOutcome,
  MediaType,
  Sensitivity,
  Tool,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain } from './adapters/brain';
import { callProtocol, callTool, listTools, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';

type Result = {
  index: number;
  externalReference: string | null;
  outcome: ImportOutcome;
  sourceId: string | null;
  reason: string | null;
  suggestedBox: string | null;
};
type Imported = { counts: Record<ImportOutcome, number>; results: Result[] };
type Row = Record<string, unknown>;

const WORK_BOX = 'work-personal';
const VAULT = { slug: 'work-vault', name: 'Work vault', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: true };
const PLAIN_TEXT = 'Quarterly planning notes for the roadmap';
const ORIGINAL_DATE = '2019-03-04';
const UNKNOWN_SHA = 'f'.repeat(64);
const HEAVY_COUNT = 5;
const HEAVY_TEXT_LENGTH = 160_000;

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

function itemOf({ overrides = {} }: { overrides?: Record<string, unknown> }): Record<string, unknown> {
  return {
    externalReference: 'notion:page-1',
    originalDate: ORIGINAL_DATE,
    box: WORK_BOX,
    sourceType: MediaType.Note,
    title: 'Roadmap',
    text: PLAIN_TEXT,
    model: 'importer-test',
    ...overrides,
  };
}

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function importItems({ token, items }: { token: string; items: unknown[] }): Promise<Imported> {
  const response = await callTool({ token, name: Tool.ImportSources, args: { items } });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Imported;
}

function rowsOf({ sql, params = [] }: { sql: string; params?: (string | number)[] }): Promise<Row[]> {
  return queryBrain({ owner: primaryOwner(), sql, params });
}

async function createVault({ token }: { token: string }): Promise<void> {
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: VAULT }))).toBeNull();
}

describe('import_sources', () => {
  it('is listed for the owner only and refused to every other role', async () => {
    expect((await listTools({ token: await ownerToken() })).map((tool) => tool.name)).toEqual(
      expect.arrayContaining([Tool.ImportSources, Tool.AcceptFacts]),
    );
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      const names = (await listTools({ token })).map((tool) => tool.name);
      expect(names).not.toContain(Tool.ImportSources);
      expect(names).not.toContain(Tool.AcceptFacts);
      const response = await callProtocol({ token, method: 'tools/call', params: { name: Tool.ImportSources, arguments: { items: [] } } });
      expect(await response.text()).toContain('not found');
    }
  });

  it('stores the provenance, runs the same intake as remember and proposes the classification', async () => {
    const result = await importItems({
      token: await ownerToken(),
      items: [itemOf({ overrides: { people: PEOPLE, facts: [FACT], relationships: [RELATIONSHIP], url: 'https://example.com/page' } })],
    });
    expect(result.counts).toMatchObject({ created: 1, skipped: 0, superseded: 0, error: 0 });
    const [source] = await rowsOf({
      sql: 'SELECT original_date AS originalDate, occurred_at AS occurredAt, external_reference AS externalReference, ingested_at AS ingestedAt, url, intake_model AS model, superseded_by AS supersededBy FROM sources WHERE external_reference = ?',
      params: ['notion:page-1'],
    });
    expect(source).toMatchObject({
      originalDate: ORIGINAL_DATE,
      occurredAt: ORIGINAL_DATE,
      externalReference: 'notion:page-1',
      url: 'https://example.com/page',
      model: 'importer-test',
      supersededBy: null,
    });
    expect(String(source?.ingestedAt).slice(0, 4)).not.toBe('2019');
    expect(await rowsOf({ sql: "SELECT status, origin_model AS model FROM facts_unified WHERE predicate = 'role'" })).toEqual([
      { status: 'proposed', model: 'importer-test' },
    ]);
    expect(await rowsOf({ sql: 'SELECT status, relation FROM edges_unified' })).toEqual([{ status: 'proposed', relation: 'works_with' }]);
    expect(await rowsOf({ sql: "SELECT actor, action, detail FROM audit WHERE action = 'import_sources'" })).toEqual([
      { actor: 'owner', action: 'import_sources', detail: 'note by importer-test' },
    ]);
  });

  it('skips the same reference with the same content and supersedes it when the content changes, keeping the history', async () => {
    const token = await ownerToken();
    const first = await importItems({ token, items: [itemOf({ overrides: { people: PEOPLE, facts: [FACT] } })] });
    const again = await importItems({ token, items: [itemOf({})].map((item) => ({ ...item, people: PEOPLE, facts: [FACT] })) });
    expect(again.results[0]).toMatchObject({ outcome: ImportOutcome.Skipped, sourceId: first.results[0]?.sourceId });
    expect(await rowsOf({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE external_reference IS NOT NULL' })).toEqual([{ total: 1 }]);
    const revised = await importItems({
      token,
      items: [itemOf({ overrides: { text: `${PLAIN_TEXT}, revised`, facts: [{ ...FACT, object: 'head of product' }], people: PEOPLE } })],
    });
    expect(revised.results[0]).toMatchObject({ outcome: ImportOutcome.Superseded });
    const versions = await rowsOf({
      sql: 'SELECT id, superseded_by AS supersededBy FROM sources WHERE external_reference = ? ORDER BY rowid',
      params: ['notion:page-1'],
    });
    expect(versions).toEqual([
      { id: first.results[0]?.sourceId, supersededBy: revised.results[0]?.sourceId },
      { id: revised.results[0]?.sourceId, supersededBy: null },
    ]);
    expect(
      await rowsOf({
        sql: 'SELECT source_id AS sourceId, object_text AS object, status FROM facts_unified WHERE predicate = ? ORDER BY id',
        params: ['role'],
      }),
    ).toEqual([
      { sourceId: first.results[0]?.sourceId, object: 'product lead', status: 'rejected' },
      { sourceId: revised.results[0]?.sourceId, object: 'head of product', status: 'proposed' },
    ]);
  });

  it('keeps references apart per box', async () => {
    const token = await ownerToken();
    const result = await importItems({
      token,
      items: [itemOf({}), itemOf({ overrides: { box: 'home-personal', text: 'Same reference in another box' } })],
    });
    expect(result.counts).toMatchObject({ created: 2 });
  });

  it('verifies every box, restricted included, and only items that ask for it', async () => {
    const token = await ownerToken();
    await createVault({ token });
    const result = await importItems({
      token,
      items: [
        itemOf({ overrides: { externalReference: 'plain', text: 'Plain item without verification' } }),
        itemOf({ overrides: { externalReference: 'verified', text: 'Verified item on a normal box', verify: true } }),
        itemOf({ overrides: { externalReference: 'vault', box: VAULT.slug, text: 'Verified item on a restricted box', verify: true } }),
      ],
    });
    expect(result.counts).toMatchObject({ created: 3 });
    const divergences = await rowsOf({
      sql: 'SELECT external_reference AS reference, divergences FROM sources WHERE external_reference IS NOT NULL ORDER BY rowid',
    });
    expect(divergences).toEqual([
      { reference: 'plain', divergences: '[]' },
      { reference: 'verified', divergences: JSON.stringify([Divergence.DomainMismatch]) },
      { reference: 'vault', divergences: JSON.stringify([Divergence.DomainMismatch]) },
    ]);
    const verified = await rowsOf({
      sql: 'SELECT s.external_reference AS reference FROM source_verification v JOIN sources s ON s.id = v.source_id ORDER BY s.rowid',
    });
    expect(verified).toEqual([{ reference: 'verified' }, { reference: 'vault' }]);
  });

  it('answers per item and one bad item never aborts the batch', async () => {
    const token = await ownerToken();
    const result = await importItems({
      token,
      items: [
        itemOf({ overrides: { externalReference: 'good-1', text: 'First good note' } }),
        { externalReference: 'no-text', box: WORK_BOX },
        itemOf({ overrides: { externalReference: 'bad-box', box: 'nowhere', text: 'Note for a missing box' } }),
        itemOf({ overrides: { externalReference: 'raised', text: 'Revisao do contrato de sociedade com o socio' } }),
        itemOf({ overrides: { externalReference: 'no-media', text: 'Note with media', media: [UNKNOWN_SHA] } }),
        'not even an object',
        itemOf({ overrides: { externalReference: 'good-2', text: 'Second good note' } }),
      ],
    });
    expect(result.results.map(({ externalReference, outcome }) => [externalReference, outcome])).toEqual([
      ['good-1', ImportOutcome.Created],
      ['no-text', ImportOutcome.Error],
      ['bad-box', ImportOutcome.Error],
      ['raised', ImportOutcome.Error],
      ['no-media', ImportOutcome.Error],
      [null, ImportOutcome.Error],
      ['good-2', ImportOutcome.Created],
    ]);
    expect(result.results[1]?.reason).toContain('text');
    expect(result.results[2]?.reason).toBe('Box not found');
    expect(result.results[3]?.reason).toContain('does not fit box work-personal');
    const suggestedBox = result.results[3]?.suggestedBox;
    expect(typeof suggestedBox).toBe('string');
    expect(result.results[3]?.reason).toContain(`use box ${suggestedBox}`);
    expect(result.results.filter((_, index) => index !== 3).map((entry) => entry.suggestedBox)).toEqual(Array(6).fill(null));
    expect(result.results[4]?.reason).toBe(`Media not uploaded: ${UNKNOWN_SHA}`);
    expect(result.counts).toMatchObject({ created: 2, error: 5 });
    expect(
      await rowsOf({ sql: 'SELECT external_reference AS reference FROM sources WHERE external_reference IS NOT NULL ORDER BY rowid' }),
    ).toEqual([{ reference: 'good-1' }, { reference: 'good-2' }]);
  });

  it('stores raised content in a restricted box at the box sensitivity with a divergence and an audit row', async () => {
    const token = await ownerToken();
    await createVault({ token });
    const result = await importItems({
      token,
      items: [
        itemOf({ overrides: { externalReference: 'raised-vault', box: VAULT.slug, text: 'Revisao do contrato de sociedade com o socio' } }),
      ],
    });
    expect(result.results[0]).toMatchObject({ outcome: ImportOutcome.Created, reason: null, suggestedBox: null });
    const [stored] = await rowsOf({
      sql: 'SELECT s.sensitivity AS sensitivity, s.divergences AS divergences, b.slug AS box FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.external_reference = ?',
      params: ['raised-vault'],
    });
    expect(stored).toMatchObject({ sensitivity: VAULT.sensitivity, box: VAULT.slug });
    const divergences = JSON.parse(String(stored?.divergences)) as string[];
    expect(divergences).toHaveLength(1);
    expect(divergences[0]).toMatch(/^sensitivity floor \w+ above restricted box work-vault$/);
    expect(
      await rowsOf({ sql: 'SELECT detail FROM audit WHERE target_id = ? ORDER BY id', params: [String(result.results[0]?.sourceId)] }),
    ).toEqual([{ detail: 'note by importer-test' }, { detail: divergences[0] }]);
  });

  it('skips a different reference whose content is already in the box', async () => {
    const token = await ownerToken();
    await importItems({ token, items: [itemOf({})] });
    const result = await importItems({ token, items: [itemOf({ overrides: { externalReference: 'notion:page-2' } })] });
    expect(result.results[0]).toMatchObject({ outcome: ImportOutcome.Skipped, reason: 'Same content is already registered in this box' });
  });

  it('bounds the count, the bytes and the reference length of a call', async () => {
    const token = await ownerToken();
    const tooMany = await callTool({
      token,
      name: Tool.ImportSources,
      args: { items: Array.from({ length: IMPORT_BATCH_MAX_ITEMS + 1 }, () => itemOf({})) },
    });
    expect(toolError(tooMany)).not.toBeNull();
    const heavy = Array.from({ length: HEAVY_COUNT }, (_, index) =>
      itemOf({ overrides: { externalReference: `heavy-${index}`, text: 'x'.repeat(HEAVY_TEXT_LENGTH) } }),
    );
    expect(HEAVY_COUNT * HEAVY_TEXT_LENGTH).toBeGreaterThan(IMPORT_BATCH_MAX_BYTES);
    expect(toolError(await callTool({ token, name: Tool.ImportSources, args: { items: heavy } }))).not.toBeNull();
    const longReference = 'r'.repeat(EXTERNAL_REFERENCE_MAX_LENGTH + 1);
    const result = await importItems({ token, items: [itemOf({ overrides: { externalReference: longReference } })] });
    expect(result.results[0]?.outcome).toBe(ImportOutcome.Error);
  });
});
