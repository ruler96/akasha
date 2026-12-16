import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, toolContent } from './client';
import { queryBrain } from './brain';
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
    const result = toolContent(await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['Rafael'] } })) as unknown[];
    expect(await countReads()).toBe(before + 1);
    const last = await firstRow({ sql: 'SELECT role, client_id AS clientId, tool, count FROM read_audit ORDER BY id DESC LIMIT 1' });
    expect(last).toEqual({ role: AgentRole.Mentor, clientId: token.clientId, tool: Tool.Search, count: result.length });
  });

  it('a read without results is also audited', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const before = await countReads();
    await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['nonexistentterm'] } });
    expect(await countReads()).toBe(before + 1);
    const last = await firstRow({ sql: 'SELECT count FROM read_audit ORDER BY id DESC LIMIT 1' });
    expect(last.count).toBe(0);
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
});
