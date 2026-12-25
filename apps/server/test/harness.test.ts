import {
  AgentRole,
  CONNECTION_BOX_PROTOCOL,
  LanguageFallbackReason,
  LanguageSource,
  MEMORY_PROTOCOL,
  MEMORY_PROTOCOL_URI,
  SCOPES_CURRENT_URI,
  TranscriptionLanguage,
  Tool,
  VerificationLanguage,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { withinBudget } from '../src/budget';
import { PromptName } from '../src/harness-enums';
import { callProtocol, callTool, obtainToken, readProtocolBody, toolContent, type ProtocolResponse } from './client';
import { queryBrain } from './adapters/brain';
import { createOwner, primaryOwner, type TestOwner } from './owners';

type Brief = {
  openCommitments: { description: string }[];
  recentFacts: { predicate: string; object: string }[];
  pending: { enrichment: number; proposedFacts: number; proposedRelationships: number; automaticRelationships: number };
  truncated: boolean;
};
type Status = {
  server: { name: string; version: string };
  role: string;
  connection: { state: string; selection: { mode: string; boxes: string[] } | null };
  boxes: { slug: string; sources: number; facts: number; entities: number }[];
  pendingEnrichment: number;
  language?: { verification: string; transcription: string; source: string; reason: string | null };
};
type Scopes = {
  role: string;
  domains: string[];
  maxSensitivity: string;
  connection: { state: string };
  boxes: { slug: string; domain: string; sensitivity: string }[];
};
type Listing = { result?: { prompts?: { name: string }[]; resources?: { uri: string }[]; contents?: { uri: string; text: string }[] } };

const WORK_BOX = 'work-personal';
const HEALTH_BOX = 'health-intimate';
const LEASE_COMMITMENT = 'Review the lease agreement';
const REPORT_COMMITMENT = 'Send the Vento Sul report';
const APPOINTMENT_COMMITMENT = 'Return appointment';
const LAWYER_PREDICATE = 'lawyer_of';
const PROMPT_COUNT = 3;
const TINY_BUDGET = 20;

async function tokenOf({ role, owner = primaryOwner() }: { role: AgentRole; owner?: TestOwner }): Promise<string> {
  return (await obtainToken({ owner, role })).access_token;
}

async function content<Shape>({ token, name, args = {} }: { token: string; name: string; args?: Record<string, unknown> }): Promise<Shape> {
  return toolContent(await callTool({ token, name, args })) as Shape;
}

async function protocolResult({
  token,
  method,
  params = {},
}: {
  token: string;
  method: string;
  params?: Record<string, unknown>;
}): Promise<ProtocolResponse & Listing> {
  return (await readProtocolBody(await callProtocol({ token, method, params }))) as ProtocolResponse & Listing;
}

async function promptText({ token, name, args = {} }: { token: string; name: string; args?: Record<string, string> }): Promise<string> {
  const response = await protocolResult({ token, method: 'prompts/get', params: { name, arguments: args } });
  return JSON.stringify(response.result);
}

async function scopesOf({ token }: { token: string }): Promise<Scopes> {
  const response = await protocolResult({ token, method: 'resources/read', params: { uri: SCOPES_CURRENT_URI } });
  const text = response.result?.contents?.[0]?.text;
  if (text === undefined) throw new Error('Resource without text');
  return JSON.parse(text) as Scopes;
}

describe('the memory protocol surface', () => {
  it('initialize carries the memory protocol and the connection box protocol as instructions', async () => {
    const token = await tokenOf({ role: AgentRole.Mentor });
    const initialized = await protocolResult({
      token,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } },
    });
    expect(initialized.result?.instructions).toBe(MEMORY_PROTOCOL);
    expect(MEMORY_PROTOCOL).toContain(CONNECTION_BOX_PROTOCOL);
  });

  it('prompts/list returns the three prompts for every role', async () => {
    const names = [];
    for (const role of [AgentRole.Owner, AgentRole.Content]) {
      const response = await protocolResult({ token: await tokenOf({ role }), method: 'prompts/list' });
      names.push(response.result?.prompts?.map((prompt) => prompt.name).sort());
    }
    const expected = Object.values(PromptName).sort();
    expect(expected).toHaveLength(PROMPT_COUNT);
    expect(names).toEqual([expected, expected]);
  });

  it('prompts point at the protocol resource and the weekly review follows the role', async () => {
    const owner = await tokenOf({ role: AgentRole.Owner });
    const mentor = await tokenOf({ role: AgentRole.Mentor });
    const recall = await promptText({ token: mentor, name: PromptName.Recall, args: { topic: 'Vento Sul' } });
    expect(recall).toContain('Vento Sul');
    expect(recall).toContain(MEMORY_PROTOCOL_URI);
    expect(await promptText({ token: mentor, name: PromptName.RememberThis })).toContain(Tool.Remember);
    expect(await promptText({ token: owner, name: PromptName.WeeklyReview })).toContain(Tool.ReviewFact);
    expect(await promptText({ token: mentor, name: PromptName.WeeklyReview })).not.toContain(Tool.ReviewFact);
  });

  it('resources/list names both resources and the protocol resource reads the constant', async () => {
    const token = await tokenOf({ role: AgentRole.Mentor });
    const listing = await protocolResult({ token, method: 'resources/list' });
    expect(listing.result?.resources?.map((resource) => resource.uri).sort()).toEqual([MEMORY_PROTOCOL_URI, SCOPES_CURRENT_URI].sort());
    const read = await protocolResult({ token, method: 'resources/read', params: { uri: MEMORY_PROTOCOL_URI } });
    expect(read.result?.contents?.[0]?.text).toBe(MEMORY_PROTOCOL);
  });

  it('akasha://scopes/current lists only what the role and the selection reach', async () => {
    const token = await tokenOf({ role: AgentRole.Health });
    const before = await scopesOf({ token });
    expect(before.role).toBe(AgentRole.Health);
    expect([...before.domains].sort()).toEqual(['health', 'mind']);
    expect(before.maxSensitivity).toBe('intimate');
    expect(before.connection.state).toBe('unanswered');
    expect(before.boxes.every((box) => ['health', 'mind'].includes(box.domain) && box.sensitivity !== 'secret')).toBe(true);
    expect(before.boxes.map((box) => box.slug)).toContain(HEALTH_BOX);
    await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [HEALTH_BOX] } });
    const after = await scopesOf({ token });
    expect(after.connection.state).toBe('selected');
    expect(after.boxes.map((box) => box.slug)).toEqual([HEALTH_BOX]);
  });

  it('an unknown resource is an error', async () => {
    const token = await tokenOf({ role: AgentRole.Owner });
    const response = await protocolResult({ token, method: 'resources/read', params: { uri: 'akasha://nothing' } });
    expect(response.error).toBeDefined();
  });
});

describe('brief', () => {
  it('owner sees every domain, mentor does not see the secret legal items', async () => {
    const owner = await content<Brief>({ token: await tokenOf({ role: AgentRole.Owner }), name: Tool.Brief });
    expect(owner.openCommitments.map((commitment) => commitment.description)).toEqual(
      expect.arrayContaining([LEASE_COMMITMENT, REPORT_COMMITMENT, APPOINTMENT_COMMITMENT]),
    );
    expect(owner.recentFacts.map((fact) => fact.predicate)).toContain(LAWYER_PREDICATE);
    const mentor = await content<Brief>({ token: await tokenOf({ role: AgentRole.Mentor }), name: Tool.Brief });
    const mentorText = JSON.stringify(mentor);
    expect(mentor.openCommitments.map((commitment) => commitment.description)).toEqual(
      expect.arrayContaining([REPORT_COMMITMENT, APPOINTMENT_COMMITMENT]),
    );
    expect(mentorText).not.toContain(LEASE_COMMITMENT);
    expect(mentorText).not.toContain(LAWYER_PREDICATE);
    expect(mentor.truncated).toBe(false);
  });

  it('a role with no domain in the data gets an empty brief', async () => {
    const brief = await content<Brief>({ token: await tokenOf({ role: AgentRole.Content }), name: Tool.Brief });
    expect(brief.openCommitments).toEqual([]);
    expect(brief.recentFacts).toEqual([]);
    expect(brief.pending).toEqual({ enrichment: 0, proposedFacts: 0, proposedRelationships: 0, automaticRelationships: 0 });
  });

  it('respects the connection selection', async () => {
    const token = await tokenOf({ role: AgentRole.Mentor });
    await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [WORK_BOX] } });
    const brief = await content<Brief>({ token, name: Tool.Brief });
    expect(brief.openCommitments.map((commitment) => commitment.description)).toEqual([REPORT_COMMITMENT]);
    expect(JSON.stringify(brief)).not.toContain(APPOINTMENT_COMMITMENT);
  });

  it('keeps the items that fit the budget and drops the rest', () => {
    const items = ['a'.repeat(8), 'b'.repeat(8), 'c'.repeat(8)];
    const { kept, used } = withinBudget({ items, budget: TINY_BUDGET });
    expect(kept).toEqual([items[0], items[1]]);
    expect(used).toBeLessThanOrEqual(TINY_BUDGET);
  });

  it('never shows another owner what this owner stored', async () => {
    const rival = await createOwner();
    const brief = await content<Brief>({ token: await tokenOf({ role: AgentRole.Owner, owner: rival }), name: Tool.Brief });
    expect(brief.openCommitments).toEqual([]);
    expect(brief.recentFacts).toEqual([]);
  });
});

describe('status', () => {
  it('names the owner language and, for a locale with no Jev texts, the reason it fell back', async () => {
    const owner = await tokenOf({ role: AgentRole.Owner });
    await callTool({ token: owner, name: Tool.SetUserLocale, args: { locale: 'en-GB', timeZone: 'Europe/London' } });
    const fallback = await content<Status>({ token: owner, name: Tool.Status });
    expect(fallback.language).toEqual({
      verification: VerificationLanguage.English,
      transcription: TranscriptionLanguage.English,
      source: LanguageSource.Fallback,
      reason: LanguageFallbackReason.NoTextForLocale,
    });
    await callTool({ token: owner, name: Tool.SetUserLocale, args: { locale: 'pt-BR', timeZone: 'America/Sao_Paulo' } });
    const portuguese = await content<Status>({ token: owner, name: Tool.Status });
    expect(portuguese.language).toEqual({
      verification: VerificationLanguage.Portuguese,
      transcription: TranscriptionLanguage.Portuguese,
      source: LanguageSource.Locale,
      reason: null,
    });
  });

  it('reports version, role, the connection state and the counts of the visible boxes only', async () => {
    const token = await tokenOf({ role: AgentRole.Mentor });
    const before = await content<Status>({ token, name: Tool.Status });
    expect(before.server).toEqual({ name: 'akasha', version: expect.any(String) });
    expect(before.role).toBe(AgentRole.Mentor);
    expect(before.connection).toEqual({ state: 'unanswered', selection: null });
    const health = before.boxes.find((box) => box.slug === HEALTH_BOX);
    expect(health).toMatchObject({ sources: 1, facts: 2, entities: 2 });
    expect(before.boxes.map((box) => box.slug)).not.toContain('legal-secret');
    await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [WORK_BOX] } });
    const after = await content<Status>({ token, name: Tool.Status });
    expect(after.connection.state).toBe('selected');
    expect(after.boxes.map((box) => box.slug)).toEqual([WORK_BOX]);
  });

  it('counts the pending enrichment inside the scope', async () => {
    const owner = await tokenOf({ role: AgentRole.Owner });
    const pending = await content<unknown[]>({ token: owner, name: Tool.PendingEnrichment });
    expect((await content<Status>({ token: owner, name: Tool.Status })).pendingEnrichment).toBe(pending.length);
    expect((await content<Status>({ token: await tokenOf({ role: AgentRole.Content }), name: Tool.Status })).pendingEnrichment).toBe(0);
  });

  it('shows another owner only their own counts', async () => {
    const rival = await createOwner();
    const status = await content<Status>({ token: await tokenOf({ role: AgentRole.Owner, owner: rival }), name: Tool.Status });
    expect(status.boxes.every((box) => box.sources === 0 && box.facts === 0 && box.entities === 0)).toBe(true);
  });

  it('brief and status are audited by count and never with content', async () => {
    const token = await tokenOf({ role: AgentRole.Mentor });
    await callTool({ token, name: Tool.Brief, args: {} });
    await callTool({ token, name: Tool.Status, args: {} });
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT tool, count FROM read_audit WHERE tool IN (?, ?) AND role = ? ORDER BY id',
      params: [Tool.Brief, Tool.Status, AgentRole.Mentor],
    });
    expect(rows.map((row) => row.tool)).toEqual(expect.arrayContaining([Tool.Brief, Tool.Status]));
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['count', 'tool']);
  });
});
