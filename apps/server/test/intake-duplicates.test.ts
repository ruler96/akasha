import { AgentRole, MediaType, NotImportedReason, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain } from './adapters/brain';
import { callTool, listTools, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';

type Group = { key: string; sourceIds: string[]; boxSlugs: string[] };
type NotImportedGroup = { key: string; boxSlugs: string[] };
type Report = {
  contentHashes: { count: number; groups: Group[] };
  externalReferences: { count: number; groups: Group[] };
  notImported: { count: number; groups: NotImportedGroup[] };
};
type Row = Record<string, unknown>;

const WORK_BOX = 'work-personal';
const HOME_BOX = 'home-personal';
const UNSUPPORTED_DETAIL = 'image/heic';

function itemOf({ reference, box, text }: { reference: string; box: string; text: string }) {
  return {
    externalReference: reference,
    originalDate: '2019-03-04',
    box,
    sourceType: MediaType.Note,
    title: reference,
    text,
    model: 'intake-duplicates-test',
  };
}

function idOf({ ids, reference }: { ids: Record<string, string>; reference: string }): string {
  const id = ids[reference];
  if (id === undefined) throw new Error(`No source for ${reference}`);
  return id;
}

function groupOf({ groups, key }: { groups: Group[]; key: string }): Group {
  const group = groups.find((candidate) => candidate.key === key);
  if (group === undefined) throw new Error(`No group for ${key}`);
  return group;
}

function groupContaining({ groups, sourceId }: { groups: Group[]; sourceId: string }): Group {
  const group = groups.find((candidate) => candidate.sourceIds.includes(sourceId));
  if (group === undefined) throw new Error(`No group contains ${sourceId}`);
  return group;
}

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function importItems({ token, items }: { token: string; items: unknown[] }): Promise<Record<string, string>> {
  const response = await callTool({ token, name: Tool.ImportSources, args: { items } });
  expect(toolError(response)).toBeNull();
  const { results } = toolContent(response) as { results: { externalReference: string; sourceId: string }[] };
  return Object.fromEntries(results.map((result) => [result.externalReference, result.sourceId]));
}

async function report({ token, limit }: { token: string; limit?: number }): Promise<Report> {
  const response = await callTool({ token, name: Tool.IntakeDuplicates, args: limit === undefined ? {} : { limit } });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Report;
}

async function firstRowOf({ sql }: { sql: string }): Promise<Row> {
  const [row] = await queryBrain({ owner: primaryOwner(), sql, params: [] });
  if (row === undefined) throw new Error(`No row for ${sql}`);
  return row;
}

async function countOf({ sql }: { sql: string }): Promise<number> {
  return Number((await firstRowOf({ sql })).total);
}

describe('intake_duplicates', () => {
  it('is listed for the owner only', async () => {
    expect((await listTools({ token: await ownerToken() })).map((tool) => tool.name)).toContain(Tool.IntakeDuplicates);
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    await others.reduce(async (previous, role) => {
      await previous;
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      expect((await listTools({ token })).map((tool) => tool.name)).not.toContain(Tool.IntakeDuplicates);
    }, Promise.resolve());
  });

  it('reports the same text in two boxes with each source and box', async () => {
    const token = await ownerToken();
    const text = 'Reunião de planejamento do trimestre com o time de produto, pauta a confirmar.';
    const ids = await importItems({
      token,
      items: [
        itemOf({ reference: 'dup-same-text-work', box: WORK_BOX, text }),
        itemOf({ reference: 'dup-same-text-home', box: HOME_BOX, text }),
      ],
    });
    const group = groupContaining({
      groups: (await report({ token })).contentHashes.groups,
      sourceId: idOf({ ids, reference: 'dup-same-text-work' }),
    });
    expect([...group.sourceIds].sort()).toEqual(
      [idOf({ ids, reference: 'dup-same-text-work' }), idOf({ ids, reference: 'dup-same-text-home' })].sort(),
    );
    expect([...group.boxSlugs].sort()).toEqual([HOME_BOX, WORK_BOX].sort());
  });

  it('reports the same external reference used in two boxes', async () => {
    const token = await ownerToken();
    await importItems({
      token,
      items: [
        itemOf({ reference: 'shared-reference-across', box: WORK_BOX, text: 'Primeira versão da ata da reunião de março.' }),
        itemOf({ reference: 'shared-reference-across', box: HOME_BOX, text: 'Segunda versão da ata da reunião de março.' }),
      ],
    });
    const group = groupOf({ groups: (await report({ token })).externalReferences.groups, key: 'shared-reference-across' });
    expect([...group.boxSlugs].sort()).toEqual([HOME_BOX, WORK_BOX].sort());
    expect(group.sourceIds).toHaveLength(2);
  });

  it('ignores a superseded source when a reference is used in one box only', async () => {
    const token = await ownerToken();
    await importItems({
      token,
      items: [itemOf({ reference: 'same-box-reference', box: WORK_BOX, text: 'Primeira redação da nota da caixa de trabalho.' })],
    });
    await importItems({
      token,
      items: [itemOf({ reference: 'same-box-reference', box: WORK_BOX, text: 'Segunda redação da nota da caixa de trabalho.' })],
    });
    expect((await report({ token })).externalReferences.groups.map((group) => group.key)).not.toContain('same-box-reference');
  });

  it('reports the live source of a reference after its earlier version is superseded', async () => {
    const token = await ownerToken();
    const first = await importItems({
      token,
      items: [itemOf({ reference: 'superseded-reference', box: WORK_BOX, text: 'Versão antiga da ata compartilhada.' })],
    });
    const second = await importItems({
      token,
      items: [itemOf({ reference: 'superseded-reference', box: WORK_BOX, text: 'Versão nova da ata compartilhada.' })],
    });
    const third = await importItems({
      token,
      items: [itemOf({ reference: 'superseded-reference', box: HOME_BOX, text: 'Cópia da ata compartilhada na outra caixa.' })],
    });
    const group = groupOf({ groups: (await report({ token })).externalReferences.groups, key: 'superseded-reference' });
    expect([...group.sourceIds].sort()).toEqual(
      [idOf({ ids: second, reference: 'superseded-reference' }), idOf({ ids: third, reference: 'superseded-reference' })].sort(),
    );
    expect(group.sourceIds).not.toContain(idOf({ ids: first, reference: 'superseded-reference' }));
  });

  it('reports a sha256 recorded as not imported in two boxes', async () => {
    const token = await ownerToken();
    const sha256 = 'c'.repeat(64);
    const item = (box: string) => ({
      box,
      name: 'foto.heic',
      mime: 'image/heic',
      size: 2048,
      sha256,
      reason: NotImportedReason.NotSupportedYet,
      detail: UNSUPPORTED_DETAIL,
    });
    expect(
      toolError(await callTool({ token, name: Tool.RecordNotImported, args: { items: [item(WORK_BOX), item(HOME_BOX)] } })),
    ).toBeNull();
    const group = (await report({ token })).notImported.groups.find((candidate) => candidate.key === sha256);
    if (group === undefined) throw new Error('No not-imported group');
    expect([...group.boxSlugs].sort()).toEqual([HOME_BOX, WORK_BOX].sort());
  });

  it('leaves a source that is alone in its box out of every group', async () => {
    const token = await ownerToken();
    const ids = await importItems({
      token,
      items: [itemOf({ reference: 'unique-alone-in-box', box: WORK_BOX, text: 'Anotação única que não se repete em nenhuma caixa.' })],
    });
    const everyGroup = (await report({ token })).contentHashes.groups.flatMap((group) => group.sourceIds);
    expect(everyGroup).not.toContain(idOf({ ids, reference: 'unique-alone-in-box' }));
  });

  it('is read-only', async () => {
    const token = await ownerToken();
    const sourcesBefore = await countOf({ sql: 'SELECT COUNT(*) AS total FROM sources' });
    const notImportedBefore = await countOf({ sql: 'SELECT COUNT(*) AS total FROM not_imported' });
    await report({ token });
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM sources' })).toBe(sourcesBefore);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM not_imported' })).toBe(notImportedBefore);
  });

  it('bounds the groups with the limit and reports the full counts', async () => {
    const token = await ownerToken();
    await importItems({
      token,
      items: [
        itemOf({ reference: 'bound-first-work', box: WORK_BOX, text: 'Primeira nota repetida nas duas caixas.' }),
        itemOf({ reference: 'bound-first-home', box: HOME_BOX, text: 'Primeira nota repetida nas duas caixas.' }),
        itemOf({ reference: 'bound-second-work', box: WORK_BOX, text: 'Segunda nota repetida nas duas caixas.' }),
        itemOf({ reference: 'bound-second-home', box: HOME_BOX, text: 'Segunda nota repetida nas duas caixas.' }),
      ],
    });
    const limited = await report({ token, limit: 1 });
    expect(limited.contentHashes.groups).toHaveLength(1);
    expect(limited.contentHashes.count).toBe(2);
  });

  it('records the read in the read audit with the number of rows returned', async () => {
    const token = await ownerToken();
    const response = await report({ token });
    const returned =
      response.contentHashes.groups.flatMap((group) => group.sourceIds).length +
      response.externalReferences.groups.flatMap((group) => group.sourceIds).length +
      response.notImported.groups.flatMap((group) => group.boxSlugs).length;
    const last = await firstRowOf({ sql: 'SELECT tool, count FROM read_audit ORDER BY id DESC LIMIT 1' });
    expect(last.tool).toBe(Tool.IntakeDuplicates);
    expect(Number(last.count)).toBe(returned);
  });
});
