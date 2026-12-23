import { AgentRole, Domain, RelationKind, Sensitivity, Tool } from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { queryBrain } from './brain';
import { callTool, obtainToken, toolContent, toolError, type ProtocolResponse } from './client';
import { callToolWithGrant } from './grant-client';
import { primaryOwner } from './owners';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const ALPHA_TEXT = 'Marta Dias owns the alpha account';
const OPEN_BOX_TEXT = 'Marta Dias leads the roadmap review';
const SEARCH_LIMIT = 50;
const RECORD_LIMIT = 500;

type Call = { label: string; name: Tool; args: (alphaSourceId: string) => Record<string, unknown>; mustSucceed: boolean };

const CALLS: Call[] = [
  { label: 'search for a term only in box A', name: Tool.Search, args: () => ({ terms: ['ALPHA_SECRET'], limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'search for a name only in box A', name: Tool.Search, args: () => ({ terms: ['Carolina'], limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'person in box A only', name: Tool.Person, args: () => ({ name: 'Carolina Alpha', limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'person shared by both boxes', name: Tool.Person, args: () => ({ name: 'Marta Dias', limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'neighbors of the shared person', name: Tool.Neighbors, args: () => ({ entity: 'Marta Dias', limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'neighbors of the box A only person', name: Tool.Neighbors, args: () => ({ entity: 'Carolina Alpha', limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'path between the box A person and the shared person', name: Tool.Path, args: () => ({ box: CAREER.slug, from: 'Marta Dias', to: 'Carolina Alpha', maxDepth: 3 }), mustSucceed: false },
  { label: 'relationship timeline across box A', name: Tool.RelationshipTimeline, args: () => ({ entity: 'Marta Dias', other: 'Carolina Alpha', limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'timeline of the box A only person', name: Tool.Timeline, args: () => ({ entity: 'Carolina Alpha', limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'timeline without a person', name: Tool.Timeline, args: () => ({ limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'open commitments', name: Tool.OpenCommitments, args: () => ({ limit: SEARCH_LIMIT }), mustSucceed: true },
  { label: 'brief', name: Tool.Brief, args: () => ({}), mustSucceed: true },
  { label: 'read_source of a box A source', name: Tool.ReadSource, args: (alphaSourceId) => ({ sourceId: alphaSourceId }), mustSucceed: false },
  { label: 'read_sources of a box A source', name: Tool.ReadSources, args: (alphaSourceId) => ({ sourceIds: [alphaSourceId], query: 'ALPHA_SECRET' }), mustSucceed: false },
  { label: 'identity of the shared person in box B', name: Tool.IdentityOf, args: () => ({ box: CAREER.slug, entity: 'Marta Dias' }), mustSucceed: true },
  { label: 'identity of the box A person in box A', name: Tool.IdentityOf, args: () => ({ box: CLIENT.slug, entity: 'Marta Dias' }), mustSucceed: false },
  { label: 'export of every visible record', name: Tool.ExportRecords, args: () => ({ limit: RECORD_LIMIT }), mustSucceed: true },
];

let alphaSourceId: string;

async function rememberIn({
  box,
  text,
  classification,
}: {
  box: typeof CAREER | typeof CLIENT;
  text: string;
  classification: Record<string, unknown>;
}): Promise<string> {
  const token = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
  const response = await callTool({
    token,
    name: Tool.Remember,
    args: {
      sourceType: 'note',
      title: 'Test',
      model: 'test',
      text,
      box: box.slug,
      domain: box.domain,
      sensitivity: box.sensitivity,
      classification,
    },
  });
  expect(toolError(response)).toBeNull();
  return (toolContent(response) as { sourceId: string }).sourceId;
}

beforeEach(async () => {
  const token = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
  for (const box of [CAREER, CLIENT]) {
    const created = await callTool({
      token,
      name: Tool.CreateBox,
            args: box,
    });
    expect(toolError(created)).toBeNull();
  }
  alphaSourceId = await rememberIn({
    box: CLIENT,
    text: ALPHA_TEXT,
    classification: {
      people: [
        { canonical: 'Carolina Alpha', mention: 'Carolina' },
        { canonical: 'Marta Dias', mention: 'Marta' },
      ],
      dates: [],
      commitments: [{ who: 'Marta Dias', what: 'Renew the alpha contract', due: '2099-01-01' }],
      facts: [{ subject: 'Marta Dias', predicate: 'role', object: 'alpha account owner', validFrom: '2026-01-01', confidence: 0.9 }],
    },
  });
  await rememberIn({
    box: CAREER,
    text: OPEN_BOX_TEXT,
    classification: {
      people: [
        { canonical: 'Marta Dias', mention: 'Marta' },
        { canonical: 'Paulo Reis', mention: 'Paulo' },
      ],
      dates: [],
      commitments: [{ who: 'Marta Dias', what: 'Send the roadmap', due: '2099-01-01' }],
      facts: [{ subject: 'Marta Dias', predicate: 'role', object: 'product lead', validFrom: '2026-01-01', confidence: 0.9 }],
    },
  });
  await queryBrain({ owner: primaryOwner(), sql: "UPDATE facts SET status = 'accepted'", params: [] });
  await queryBrain({ owner: primaryOwner(), sql: "UPDATE edges SET status = 'accepted' WHERE status = 'proposed'", params: [] });
  const martas = await queryBrain({
    owner: primaryOwner(),
    sql: "SELECT e.id AS id, b.slug AS slug FROM entities e JOIN boxes b ON b.id = e.box_id WHERE e.canonical_name = 'Marta Dias' ORDER BY b.slug",
    params: [],
  });
  const martaInA = martas.find((row) => row.slug === CLIENT.slug);
  const martaInB = martas.find((row) => row.slug === CAREER.slug);
  if (martaInA === undefined || martaInB === undefined) throw new Error('Marta Dias not seeded in both boxes');
  const linked = await callTool({ token, name: Tool.LinkIdentity, args: { entityAId: martaInA.id, entityBId: martaInB.id } });
  expect(toolError(linked)).toBeNull();
});

function leaksOf({ response, markers }: { response: ProtocolResponse; markers: string[] }): string[] {
  const serialized = JSON.stringify(response);
  return markers.filter((marker) => serialized.includes(marker));
}

describe('a grant for box B only reads nothing from box A', () => {
  const markersOf = (): string[] => ['Carolina Alpha', 'ALPHA_SECRET', CLIENT.slug, CLIENT.name, alphaSourceId];

  it.each(CALLS.map((call) => [call.label, call] as const))('%s', async (_label, call) => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: call.name,
      args: call.args(alphaSourceId),
    });
    if (call.mustSucceed) expect(toolError(response)).toBeNull();
    expect(leaksOf({ response, markers: markersOf() })).toEqual([]);
  });
});

describe('positive control: a grant for box B still reads box B', () => {
  it('search finds the box B source', async () => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: Tool.Search,
      args: { terms: ['roadmap'], limit: SEARCH_LIMIT },
    });
    expect(toolError(response)).toBeNull();
    expect(JSON.stringify(response)).toContain('roadmap');
  });
});
