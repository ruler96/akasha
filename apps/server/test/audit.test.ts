import { env } from 'cloudflare:test';
import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, toolContent } from './client';

async function countReads(): Promise<number> {
  const row = await env.DATABASE.prepare('SELECT COUNT(*) AS total FROM read_audit').first<{ total: number }>();
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}

describe('read audit', () => {
  it('every read records a row with role, client, tool and count', async () => {
    const token = await obtainToken({ role: AgentRole.Mentor });
    const before = await countReads();
    const result = toolContent(await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['Rafael'] } })) as unknown[];
    expect(await countReads()).toBe(before + 1);
    const last = await env.DATABASE.prepare(
      'SELECT role, client_id AS clientId, tool, count FROM read_audit ORDER BY id DESC LIMIT 1',
    ).first<{ role: string; clientId: string; tool: string; count: number }>();
    expect(last).toEqual({ role: AgentRole.Mentor, clientId: token.clientId, tool: Tool.Search, count: result.length });
  });

  it('a read without results is also audited', async () => {
    const token = await obtainToken({ role: AgentRole.Mentor });
    const before = await countReads();
    await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['nonexistentterm'] } });
    expect(await countReads()).toBe(before + 1);
    const last = await env.DATABASE.prepare('SELECT count FROM read_audit ORDER BY id DESC LIMIT 1').first<{ count: number }>();
    expect(last?.count).toBe(0);
  });

  it('a write goes to the main audit with the role that wrote', async () => {
    const token = await obtainToken({ role: AgentRole.Mentor });
    await callTool({
      token: token.access_token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: 'Audit note', domain: Domain.Home, sensitivity: Sensitivity.Personal },
    });
    const row = await env.DATABASE.prepare(
      "SELECT actor, action, target_table AS table_name FROM audit WHERE action = 'remember' ORDER BY id DESC LIMIT 1",
    ).first<{ actor: string; action: string; table_name: string }>();
    expect(row).toEqual({ actor: AgentRole.Mentor, action: Tool.Remember, table_name: 'sources' });
  });
});
