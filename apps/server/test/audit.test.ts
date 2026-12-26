import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, sourcesOf, toolContent } from './client';
import { withBrainPorts } from './adapters/brain';
import type { AuditTestPort } from './audit-test-port';
import { primaryOwner } from './owners';

function auditsOf<Result>({ work }: { work: (audits: AuditTestPort) => Promise<Result> }): Promise<Result> {
  return withBrainPorts({ owner: primaryOwner(), work: ({ audits }) => work(audits) });
}

function countReads(): Promise<number> {
  return auditsOf({ work: (audits) => audits.readAuditCount() });
}

describe('read audit', () => {
  it('every read records a row with role, client, tool and count', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const before = await countReads();
    const result = sourcesOf({
      content: toolContent(await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['Rafael'] } })),
    });
    expect(await countReads()).toBe(before + 1);
    const last = await auditsOf({ work: (audits) => audits.lastReadAudit() });
    expect(last).toEqual({ role: AgentRole.Mentor, clientId: token.clientId, tool: Tool.Search, count: result.length });
  });

  it('a read without results is also audited', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const before = await countReads();
    const result = sourcesOf({
      content: toolContent(await callTool({ token: token.access_token, name: Tool.Search, args: { terms: ['nonexistentterm'] } })),
    });
    expect(await countReads()).toBe(before + 1);
    const last = await auditsOf({ work: (audits) => audits.lastReadAudit() });
    expect(last.count).toBe(result.length);
  });

  it('a write goes to the main audit with the role that wrote', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    await callTool({
      token: token.access_token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: 'Audit note', domain: Domain.Home, sensitivity: Sensitivity.Personal },
    });
    const row = await auditsOf({ work: (audits) => audits.lastWriteAuditOfAction({ action: Tool.Remember }) });
    expect(row).toEqual({ actor: AgentRole.Mentor, action: Tool.Remember, tableName: 'sources' });
  });

  it('a read never stores the values of its arguments', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const secretTerm = 'zanzibarledgerterm';
    await callTool({ token: token.access_token, name: Tool.Search, args: { terms: [secretTerm] } });
    await callTool({ token: token.access_token, name: Tool.Person, args: { name: 'Rafael Lima' } });
    await callTool({ token: token.access_token, name: Tool.Timeline, args: { entity: 'Rafael Lima' } });
    const columns = await auditsOf({ work: (audits) => audits.readAuditColumnNames() });
    expect(columns).not.toContain('arguments');
    const rows = await auditsOf({ work: (audits) => audits.readAuditRecords() });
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
    const rows = await auditsOf({ work: (audits) => audits.auditSummaries() });
    expect(rows).toEqual([
      { action: Tool.Remember, target: remembered.sourceId, detail: 'entity created by claude-app' },
      { action: Tool.Remember, target: remembered.sourceId, detail: 'note by claude-app' },
      { action: Tool.CorrectFact, target: '1', detail: 'fact corrected' },
    ]);
    expect(JSON.stringify(rows)).not.toContain('Ludmila');
    expect(JSON.stringify(rows)).not.toContain(secretObject);
  });
});
