import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, sourcesOf, toolContent } from './client';
import { queryBrain } from './adapters/brain';
import { primaryOwner } from './owners';

type Row = Record<string, unknown>;

async function firstRow({ sql }: { sql: string }): Promise<Row> {
  const [row] = await queryBrain({ owner: primaryOwner(), sql, params: [] });
  if (row === undefined) throw new Error('Query without rows');
  return row;
}

async function countReads(): Promise<number> {
  const row = await firstRow({ sql: 'SELECT COUNT(*) AS total FROM read_audit' });
  return row.total as number;
}

describe('read audit', () => {
  it('every read records a row with role, client, tool and count', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const before = await countReads();
    const result = sourcesOf({
      content: toolContent(await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['Rafael'] } })),
    });
    expect(await countReads()).toBe(before + 1);
    const last = await firstRow({ sql: 'SELECT role, client_id AS clientId, tool, count FROM read_audit ORDER BY id DESC LIMIT 1' });
    expect(last).toEqual({ role: AgentRole.Mentor, clientId: token.clientId, tool: Tool.Search, count: result.length });
  });

  it('a read without results is also audited', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const before = await countReads();
    const result = sourcesOf({
      content: toolContent(await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['nonexistentterm'] } })),
    });
    expect(await countReads()).toBe(before + 1);
    const last = await firstRow({ sql: 'SELECT count FROM read_audit ORDER BY id DESC LIMIT 1' });
    expect(last.count).toBe(result.length);
  });

  it('a write goes to the main audit with the role that wrote', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    await callTool({
      token: token.access_token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: 'Audit note', domain: Domain.Home, sensitivity: Sensitivity.Personal },
    });
    const row = await firstRow({
      sql: "SELECT actor, action, target_table AS table_name FROM audit WHERE action = 'remember' ORDER BY id DESC LIMIT 1",
    });
    expect(row).toEqual({ actor: AgentRole.Mentor, action: Tool.Remember, table_name: 'sources' });
  });

  it('a read never stores the values of its arguments', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const secretTerm = 'zanzibarledgerterm';
    await callTool({ token: token.access_token, name: Tool.Search, args: { terms: [secretTerm] } });
    await callTool({ token: token.access_token, name: Tool.Person, args: { name: 'Rafael Lima' } });
    await callTool({ token: token.access_token, name: Tool.Timeline, args: { entity: 'Rafael Lima' } });
    const columns = await queryBrain({ owner: primaryOwner(), sql: "SELECT name FROM pragma_table_info('read_audit')", params: [] });
    expect(columns.map((column) => column.name)).not.toContain('arguments');
    const rows = await queryBrain({ owner: primaryOwner(), sql: 'SELECT * FROM read_audit', params: [] });
    expect(JSON.stringify(rows)).not.toContain(secretTerm);
    expect(JSON.stringify(rows)).not.toContain('Rafael');
    expect(rows.map((row) => row.tool)).toEqual([Tool.Search, Tool.Person, Tool.Timeline]);
  });

  it('no write puts memory content in the audit detail', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const secretObject = 'Mapa Criativo Holdings secret';
    const remembered = toolContent(
      await callTool({
        token: token.access_token,
        name: Tool.Remember,
        args: {
          ...BASIC_INTAKE,
          model: 'claude-app',
          text: 'Ludmila Quintana moved to Lima',
          domain: Domain.Home,
          sensitivity: Sensitivity.Personal,
          classification: {
            people: [{ canonical: 'Ludmila Quintana', mention: 'Ludmila' }],
            dates: [],
            commitments: [],
            facts: [{ subject: 'Ludmila', predicate: 'lives_in', object: 'Lima', validFrom: '2026-01-01', confidence: 0.9 }],
          },
        },
      }),
    ) as { sourceId: string };
    await callTool({
      token: token.access_token,
      name: Tool.CorrectFact,
      args: { factId: 1, newObject: secretObject, validFrom: '2026-03-01' },
    });
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT action, target_id AS target, detail FROM audit ORDER BY id',
      params: [],
    });
    expect(rows).toEqual([
      { action: Tool.Remember, target: remembered.sourceId, detail: 'entity created by claude-app' },
      { action: Tool.Remember, target: remembered.sourceId, detail: 'note by claude-app' },
      { action: Tool.CorrectFact, target: '1', detail: 'fact corrected' },
    ]);
    expect(JSON.stringify(rows)).not.toContain('Ludmila');
    expect(JSON.stringify(rows)).not.toContain(secretObject);
  });
});
