import { AgentRole, Domain, ExportRecordKind, FactStatus, joinExportTextParts, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { HttpStatus } from '../src/enums';
import { MCP_BODY_MAX_BYTES, UNTRUSTED_NOTICE } from '../src/constants';
import { withBrainPorts } from './adapters/brain';
import { BASIC_INTAKE, callProtocol, callTool, listTools, obtainToken, readProtocolBody, toolContent, toolError, toolText } from './client';
import { exportEverything, exportPageOf, type ExportedPage, type ExportedRecord } from './export-everything';
import { primaryOwner } from './owners';
import { SOURCES } from './seed';

const SMALL_PAGE = 5;
const VAULT = { slug: 'vault', name: 'Vault', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const VAULT_TEXT = 'The vault memo lists the signing keys of the holding company';

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function seedVault({ token }: { token: string }): Promise<void> {
  expect(toolError(await callTool({ token, name: Tool.CreateBox, args: VAULT }))).toBeNull();
  const remembered = await callTool({
    token,
    name: Tool.Remember,
    args: { ...BASIC_INTAKE, text: VAULT_TEXT, box: VAULT.slug, domain: VAULT.domain, sensitivity: VAULT.sensitivity },
  });
  expect(toolError(remembered)).toBeNull();
}

describe('export_records', () => {
  it('is listed for the owner only and refused to every other role', async () => {
    const ownerNames = (await listTools({ token: await ownerToken() })).map((tool) => tool.name);
    expect(ownerNames).toContain(Tool.ExportRecords);
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      expect((await listTools({ token })).map((tool) => tool.name)).not.toContain(Tool.ExportRecords);
      const response = await callProtocol({ token, method: 'tools/call', params: { name: Tool.ExportRecords, arguments: {} } });
      expect(await response.text()).toContain('not found');
    }
  });

  it('wraps the stored text as untrusted content like every other reader', async () => {
    const response = await callTool({ token: await ownerToken(), name: Tool.ExportRecords, args: {} });
    expect(toolText(response).startsWith(UNTRUSTED_NOTICE)).toBe(true);
  });

  it('returns every table of the seeded brain with the totals on the first page', async () => {
    const token = await ownerToken();
    const first = await exportPageOf({ token });
    const records = await exportEverything({ token });
    const kinds = new Set(records.map((record) => record.record));
    expect(kinds).toEqual(
      new Set(
        Object.values(ExportRecordKind).filter(
          (kind) =>
            ![
              ExportRecordKind.Edge,
              ExportRecordKind.EdgeOrigin,
              ExportRecordKind.EdgeChunkJudgment,
              ExportRecordKind.EntityRedirect,
              ExportRecordKind.MergeCandidate,
              ExportRecordKind.EntityIdReservation,
              ExportRecordKind.MergedEdgeArchive,
              ExportRecordKind.EntityMergeMove,
              ExportRecordKind.SourceMedia,
              ExportRecordKind.MediaJob,
              ExportRecordKind.MediaPreparation,
              ExportRecordKind.MediaRendition,
            ].includes(kind),
        ),
      ),
    );
    const counts = first.counts;
    if (counts === null) throw new Error('First page without totals');
    Object.values(ExportRecordKind).forEach((kind) => expect(counts[kind]).toBe(records.filter((record) => record.record === kind).length));
  });

  it('carries the full text, hash, box and sensitivity of a source and facts of every status', async () => {
    const token = await ownerToken();
    await withBrainPorts({
      owner: primaryOwner(),
      work: ({ intakeInspection }) => intakeInspection.setFactStatus({ factId: 3, status: FactStatus.Rejected }),
    });
    const records = await exportEverything({ token });
    const source = records.find((record) => record.id === SOURCES.carlaLegal.id);
    expect(source).toMatchObject({
      record: ExportRecordKind.Source,
      text: SOURCES.carlaLegal.text,
      domain: SOURCES.carlaLegal.domain,
      sensitivity: SOURCES.carlaLegal.sensitivity,
    });
    expect(source?.contentHash).toHaveLength(64);
    const statuses = records.filter((record) => record.record === ExportRecordKind.Fact).map((fact) => fact.status);
    expect(statuses).toEqual(expect.arrayContaining(['accepted', 'rejected']));
  });

  it('includes a restricted box and what it holds for the owner', async () => {
    const token = await ownerToken();
    await seedVault({ token });
    const records = await exportEverything({ token });
    expect(records.find((record) => record.slug === VAULT.slug)).toMatchObject({ restricted: 1 });
    expect(records.some((record) => record.text === VAULT_TEXT)).toBe(true);
  });

  it('resumes from the cursor without duplicates or gaps', async () => {
    const token = await ownerToken();
    const whole = await exportEverything({ token, limit: 200 });
    const paged = await exportEverything({ token, limit: SMALL_PAGE });
    expect(paged).toEqual(whole);
  });

  it('exports the brain as of the first page while it keeps being written to', async () => {
    const token = await ownerToken();
    const first = await exportPageOf({ token, limit: SMALL_PAGE });
    const remembered = await callTool({
      token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: 'Written while the export pages', domain: Domain.Work, sensitivity: Sensitivity.Personal },
    });
    expect(toolError(remembered)).toBeNull();
    if (first.nextCursor === null) throw new Error('Expected a second page');
    const rest = await exportEverything({ token, limit: SMALL_PAGE, cursor: first.nextCursor });
    const everything = [...first.records, ...rest];
    expect(everything.some((record) => record.text === 'Written while the export pages')).toBe(false);
    const later = await exportEverything({ token });
    expect(later.some((record) => record.text === 'Written while the export pages')).toBe(true);
    const counts = first.counts;
    if (counts === null) throw new Error('First page without totals');
    Object.values(ExportRecordKind).forEach((kind) =>
      expect(everything.filter((record) => record.record === kind)).toHaveLength(counts[kind]),
    );
  });

  it('refuses a cursor it did not issue', async () => {
    const response = await callTool({ token: await ownerToken(), name: Tool.ExportRecords, args: { cursor: 'forged' } });
    expect(toolError(response)).toContain('Invalid export cursor');
  });

  it('audits each page with the count and no content', async () => {
    const token = await ownerToken();
    await exportPageOf({ token, limit: SMALL_PAGE });
    const rows = await withBrainPorts({ owner: primaryOwner(), work: ({ readAudit }) => readAudit.latestEntries({ limit: 1 }) });
    expect(rows).toEqual([{ tool: Tool.ExportRecords, count: SMALL_PAGE }]);
  });
});

const LARGE_SOURCE_MARKER = 'Contrato longo com cláusulas';
const LARGE_SOURCE_UNIT = '\u0001';
const LARGE_SOURCE_CHARACTERS = 155_000;
const ENCODER = new TextEncoder();

describe('export_records pages a source above the page budget', () => {
  it('splits the source into parts that read back whole, and every page stays inside the response cap', async () => {
    const token = await ownerToken();
    const text = `${LARGE_SOURCE_MARKER}${LARGE_SOURCE_UNIT.repeat(LARGE_SOURCE_CHARACTERS)}`;
    expect(
      toolError(
        await callTool({
          token,
          name: Tool.Remember,
          args: { ...BASIC_INTAKE, text, domain: Domain.Work, sensitivity: Sensitivity.Secret },
        }),
      ),
    ).toBeNull();
    const pageBytes: number[] = [];
    const collect = async ({ cursor, records }: { cursor: string | undefined; records: ExportedRecord[] }): Promise<ExportedRecord[]> => {
      const response = await callProtocol({ token, method: 'tools/call', params: { name: Tool.ExportRecords, arguments: { cursor } } });
      expect(response.status).toBe(HttpStatus.Ok);
      const body = await response.text();
      pageBytes.push(ENCODER.encode(body).length);
      const page = toolContent(await readProtocolBody(new Response(body, { headers: response.headers }))) as ExportedPage;
      const gathered = [...records, ...page.records];
      if (page.nextCursor === null) return gathered;
      return collect({ cursor: page.nextCursor, records: gathered });
    };
    const records = await collect({ cursor: undefined, records: [] });
    expect(Math.max(...pageBytes)).toBeLessThanOrEqual(MCP_BODY_MAX_BYTES);
    const sources = joinExportTextParts({ records }).filter(
      (record) => record.record === ExportRecordKind.Source && String(record.text).startsWith(LARGE_SOURCE_MARKER),
    );
    expect(sources.map((source) => source.text)).toEqual([text]);
  });
});
