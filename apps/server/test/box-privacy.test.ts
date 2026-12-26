import { AgentRole, Domain, FactStatus, RelationKind, ReviewOrigin, Sensitivity, Tool, ValidFromOrigin } from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { withBrainPorts } from './adapters/brain';
import { callTool, obtainToken, toolContent, toolError, type ProtocolResponse } from './client';
import type { CrossBoxEdgePort } from './cross-box-edge-port';
import { callToolWithGrant } from './grant-client';
import { primaryOwner } from './owners';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const ALPHA_TEXT = 'Marta Dias owns the alpha account';
const OPEN_BOX_TEXT = 'Marta Dias leads the roadmap review';
const SEARCH_LIMIT = 50;
const RECORD_LIMIT = 500;

function crossBoxEdgesOf<Result>({ work }: { work: (crossBoxEdges: CrossBoxEdgePort) => Promise<Result> }): Promise<Result> {
  return withBrainPorts({ owner: primaryOwner(), work: ({ crossBoxEdges }) => work(crossBoxEdges) });
}

type SeededIds = { alphaSourceId: string; betaSourceId: string };
type Control = { args: (ids: SeededIds) => Record<string, unknown>; marker: string };
type Call = { label: string; name: Tool; args: (ids: SeededIds) => Record<string, unknown>; control: Control };

const SEARCH_CONTROL: Control = { args: () => ({ terms: ['roadmap'], limit: SEARCH_LIMIT }), marker: 'roadmap' };
const PERSON_CONTROL: Control = { args: () => ({ name: 'Marta Dias', limit: SEARCH_LIMIT }), marker: 'Paulo Reis' };
const NEIGHBORS_CONTROL: Control = { args: () => ({ entity: 'Marta Dias', limit: SEARCH_LIMIT }), marker: 'Paulo Reis' };

const CALLS: Call[] = [
  {
    label: 'search for a term only in box A',
    name: Tool.Search,
    args: () => ({ terms: ['ALPHA_SECRET'], limit: SEARCH_LIMIT }),
    control: SEARCH_CONTROL,
  },
  {
    label: 'search for a name only in box A',
    name: Tool.Search,
    args: () => ({ terms: ['Carolina'], limit: SEARCH_LIMIT }),
    control: SEARCH_CONTROL,
  },
  {
    label: 'person in box A only',
    name: Tool.Person,
    args: () => ({ name: 'Carolina Alpha', limit: SEARCH_LIMIT }),
    control: PERSON_CONTROL,
  },
  {
    label: 'person shared by both boxes',
    name: Tool.Person,
    args: () => ({ name: 'Marta Dias', limit: SEARCH_LIMIT }),
    control: PERSON_CONTROL,
  },
  {
    label: 'neighbors of the shared person',
    name: Tool.Neighbors,
    args: () => ({ entity: 'Marta Dias', limit: SEARCH_LIMIT }),
    control: NEIGHBORS_CONTROL,
  },
  {
    label: 'neighbors of the box A only person',
    name: Tool.Neighbors,
    args: () => ({ entity: 'Carolina Alpha', limit: SEARCH_LIMIT }),
    control: NEIGHBORS_CONTROL,
  },
  {
    label: 'path between the box A person and the shared person',
    name: Tool.Path,
    args: () => ({ box: CAREER.slug, from: 'Marta Dias', to: 'Carolina Alpha', maxDepth: 3 }),
    control: { args: () => ({ box: CAREER.slug, from: 'Marta Dias', to: 'Paulo Reis', maxDepth: 3 }), marker: 'Paulo Reis' },
  },
  {
    label: 'relationship timeline across box A',
    name: Tool.RelationshipTimeline,
    args: () => ({ entity: 'Marta Dias', other: 'Carolina Alpha', limit: SEARCH_LIMIT }),
    control: { args: () => ({ entity: 'Marta Dias', other: 'Paulo Reis', limit: SEARCH_LIMIT }), marker: 'roadmap peer' },
  },
  {
    label: 'timeline of the box A only person',
    name: Tool.Timeline,
    args: () => ({ entity: 'Carolina Alpha', limit: SEARCH_LIMIT }),
    control: { args: () => ({ entity: 'Marta Dias', limit: SEARCH_LIMIT }), marker: 'product lead' },
  },
  {
    label: 'open commitments',
    name: Tool.OpenCommitments,
    args: () => ({ limit: SEARCH_LIMIT }),
    control: { args: () => ({ limit: SEARCH_LIMIT }), marker: 'Send the roadmap' },
  },
  { label: 'brief', name: Tool.Brief, args: () => ({}), control: { args: () => ({}), marker: CAREER.slug } },
  {
    label: 'read_source of a box A source',
    name: Tool.ReadSource,
    args: ({ alphaSourceId }) => ({ sourceId: alphaSourceId }),
    control: { args: ({ betaSourceId }) => ({ sourceId: betaSourceId }), marker: 'roadmap review' },
  },
  {
    label: 'read_sources of a box A source',
    name: Tool.ReadSources,
    args: ({ alphaSourceId }) => ({ sourceIds: [alphaSourceId], query: 'ALPHA_SECRET' }),
    control: { args: ({ betaSourceId }) => ({ sourceIds: [betaSourceId], query: 'roadmap' }), marker: 'roadmap review' },
  },
  {
    label: 'identity of the shared person in box B',
    name: Tool.IdentityOf,
    args: () => ({ box: CAREER.slug, entity: 'Marta Dias' }),
    control: { args: () => ({ box: CAREER.slug, entity: 'Marta Dias' }), marker: CAREER.slug },
  },
  {
    label: 'identity of the box A person in box A',
    name: Tool.IdentityOf,
    args: () => ({ box: CLIENT.slug, entity: 'Marta Dias' }),
    control: { args: () => ({ box: CAREER.slug, entity: 'Marta Dias' }), marker: CAREER.slug },
  },
];

let alphaSourceId: string;
let betaSourceId: string;

async function ownerTokenOf(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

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
      commitments: [{ who: 'Marta Dias', what: 'ALPHA_SECRET_COMMITMENT', due: '2099-01-01' }],
      facts: [{ subject: 'Marta Dias', predicate: 'role', object: 'ALPHA_SECRET_FACT', validFrom: '2026-01-01', confidence: 0.9 }],
      relationships: [
        {
          from: 'Marta Dias',
          relation: RelationKind.Friend,
          to: 'Carolina Alpha',
          label: 'ALPHA_SECRET_LINK',
          validFrom: '2024-01-01',
          confidence: 0.9,
          evidence: 'ALPHA_SECRET_LINK',
        },
      ],
    },
  });
  betaSourceId = await rememberIn({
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
      relationships: [
        {
          from: 'Marta Dias',
          relation: RelationKind.Friend,
          to: 'Paulo Reis',
          label: 'roadmap peer',
          validFrom: '2024-01-01',
          confidence: 0.9,
          evidence: 'stated in the note',
        },
      ],
    },
  });
  await withBrainPorts({ owner: primaryOwner(), work: ({ proposals }) => proposals.acceptAllFacts() });
  const edgeIds = await withBrainPorts({ owner: primaryOwner(), work: ({ proposals }) => proposals.edgeIds() });
  const ownerToken = await ownerTokenOf();
  for (const edgeId of edgeIds) {
    const reviewed = await callTool({
      token: ownerToken,
      name: Tool.ReviewRelationship,
      args: { edgeId, verdict: FactStatus.Accepted },
    });
    expect(toolError(reviewed)).toBeNull();
  }
  const martas = await crossBoxEdgesOf({
    work: (crossBoxEdges) => crossBoxEdges.boxedNamesOfNormalizedName({ normalizedName: 'marta dias' }),
  });
  const martaInA = martas.find((row) => row.slug === CLIENT.slug);
  const martaInB = martas.find((row) => row.slug === CAREER.slug);
  if (martaInA === undefined || martaInB === undefined) throw new Error('Marta Dias not seeded in both boxes');
});

function leaksOf({ response, markers }: { response: ProtocolResponse; markers: string[] }): string[] {
  const serialized = JSON.stringify(response);
  return markers.filter((marker) => serialized.includes(marker));
}

describe('a grant for box B only reads nothing from box A', () => {
  const markersOf = (): string[] => ['Carolina Alpha', 'ALPHA_SECRET', CLIENT.slug, CLIENT.name];
  const ids = (): SeededIds => ({ alphaSourceId, betaSourceId });

  it.each(CALLS.map((call) => [call.label, call] as const))('%s', async (_label, call) => {
    const control = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: call.name,
      args: call.control.args(ids()),
    });
    expect(toolError(control)).toBeNull();
    expect(JSON.stringify(control)).toContain(call.control.marker);
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: call.name,
      args: call.args(ids()),
    });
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

describe('control: the detector sees box A when the grant includes it', () => {
  it('a grant for box A and B shows the box A markers', async () => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CLIENT.slug, CAREER.slug],
      name: Tool.Search,
      args: { terms: ['alpha'], limit: SEARCH_LIMIT },
    });
    expect(leaksOf({ response, markers: ['client-alpha', 'Client Alpha'] })).toEqual(['client-alpha']);
  });
});

describe('control: the markers exist in the data', () => {
  it('an unrestricted owner finds box A text through search', async () => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: null,
      name: Tool.Search,
      args: { terms: ['alpha'], limit: SEARCH_LIMIT },
    });
    expect(JSON.stringify(response)).toContain('client-alpha');
  });

  it('an unrestricted owner sees the box A edge', async () => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: null,
      name: Tool.Neighbors,
      args: { entity: 'Marta Dias', limit: SEARCH_LIMIT },
    });
    expect(JSON.stringify(response)).toContain('Carolina Alpha');
  });

  it('an unrestricted owner finds box A commitments', async () => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: null,
      name: Tool.OpenCommitments,
      args: { limit: SEARCH_LIMIT },
    });
    expect(JSON.stringify(response)).toContain('ALPHA_SECRET_COMMITMENT');
  });
});

async function linkMartasAcrossBoxes(): Promise<void> {
  const token = await ownerTokenOf();
  await rememberIn({
    box: CAREER,
    text: 'Marta D. reviews the roadmap',
    classification: {
      people: [{ canonical: 'Marta D.', mention: 'Marta D.' }],
      dates: [],
      commitments: [],
      facts: [],
      relationships: [],
    },
  });
  await withBrainPorts({ owner: primaryOwner(), work: ({ proposals }) => proposals.acceptAllFacts() });
  const martas = await crossBoxEdgesOf({ work: (crossBoxEdges) => crossBoxEdges.boxedNamesIn({ names: ['Marta Dias', 'Marta D.'] }) });
  const martaA = martas.find((row) => row.slug === CLIENT.slug && row.name === 'Marta Dias');
  const martaD = martas.find((row) => row.slug === CAREER.slug && row.name === 'Marta D.');
  if (martaA === undefined || martaD === undefined) throw new Error('Marta rows not seeded');
  const linked = await callTool({ token, name: Tool.LinkIdentity, args: { entityAId: Number(martaA.id), entityBId: Number(martaD.id) } });
  expect(toolError(linked)).toBeNull();
}

describe('an identity link never shows the other box', () => {
  it('a grant for box B sees no name or box from box A through the link', async () => {
    await linkMartasAcrossBoxes();
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: Tool.IdentityOf,
      args: { box: CAREER.slug, entity: 'Marta D.' },
    });
    expect(toolError(response)).toBeNull();
    expect(JSON.stringify(response)).toMatch(/Marta (D\.|Dias)/);
    expect(leaksOf({ response, markers: ['Carolina Alpha', 'ALPHA_SECRET', CLIENT.slug, CLIENT.name] })).toEqual([]);
  });
});

describe('a merged-away name never reveals box A to a box B grant', () => {
  const MERGED_AWAY_NAME = 'Marta Dias';
  const MARKERS = ['Carolina Alpha', CLIENT.slug, CLIENT.name, 'ALPHA_SECRET'];
  const READS: { label: string; name: Tool; args: Record<string, unknown> }[] = [
    { label: 'person', name: Tool.Person, args: { name: MERGED_AWAY_NAME, limit: SEARCH_LIMIT } },
    { label: 'neighbors', name: Tool.Neighbors, args: { entity: MERGED_AWAY_NAME, limit: SEARCH_LIMIT } },
    { label: 'identity_of', name: Tool.IdentityOf, args: { box: CAREER.slug, entity: MERGED_AWAY_NAME } },
  ];

  it.each(READS.map((read) => [read.label, read] as const))('%s for box B sees nothing from box A', async (_label, read) => {
    await linkMartasAcrossBoxes();
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: read.name,
      args: read.args,
    });
    expect(toolError(response)).toBeNull();
    expect(leaksOf({ response, markers: MARKERS })).toEqual([]);
  });
});

describe('a box B name resolves to box B only', () => {
  const BOX_A_MARKERS = ['Carolina Alpha', CLIENT.slug, CLIENT.name, 'ALPHA_SECRET'];

  it('a grant for box B asking for its own name gets that name and no box A fact or edge', async () => {
    await linkMartasAcrossBoxes();
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name: Tool.Person,
      args: { name: 'Marta D.', limit: SEARCH_LIMIT },
    });
    expect(toolError(response)).toBeNull();
    expect(JSON.stringify(response)).toMatch(/Marta (D\.|Dias)/);
    expect(leaksOf({ response, markers: BOX_A_MARKERS })).toEqual([]);
  });
});

const SECRET_LINK_MARKER = 'ALPHA_SECRET_LINK';
const SHARED_EDGE_VALID_FROM = '2023-06-01';
const SHARED_WINDOW_SHA256 = 'a'.repeat(64);

async function boxIdOf({ slug }: { slug: string }): Promise<number> {
  const boxId = await crossBoxEdgesOf({ work: (crossBoxEdges) => crossBoxEdges.boxId({ slug }) });
  if (boxId === null) throw new Error(`Box not seeded: ${slug}`);
  return boxId;
}

async function entityIdOf({ name }: { name: string }): Promise<number> {
  const entityId = await crossBoxEdgesOf({ work: (crossBoxEdges) => crossBoxEdges.entityId({ name }) });
  if (entityId === null) throw new Error(`Entity not seeded: ${name}`);
  return entityId;
}

async function seedAlphaEdgeCitedFromCareer(): Promise<void> {
  const clientBoxId = await boxIdOf({ slug: CLIENT.slug });
  const marta = await entityIdOf({ name: 'Marta Dias' });
  const paulo = await entityIdOf({ name: 'Paulo Reis' });
  await crossBoxEdgesOf({
    work: (crossBoxEdges) =>
      crossBoxEdges.insertEdge({
        edge: {
          fromEntityId: marta,
          toEntityId: paulo,
          relation: RelationKind.Friend,
          label: SECRET_LINK_MARKER,
          validFrom: SHARED_EDGE_VALID_FROM,
          validFromOrigin: ValidFromOrigin.Stated,
          model: 'privacy-test',
          status: FactStatus.Accepted,
          evidence: SECRET_LINK_MARKER,
          sourceId: alphaSourceId,
          reviewOrigin: ReviewOrigin.Owner,
          domain: CLIENT.domain,
          sensitivity: CLIENT.sensitivity,
          boxId: clientBoxId,
        },
      }),
  });
  const edgeId = await crossBoxEdgesOf({
    work: (crossBoxEdges) =>
      crossBoxEdges.edgeIdBetween({ fromEntityId: marta, toEntityId: paulo, validFrom: SHARED_EDGE_VALID_FROM, boxId: clientBoxId }),
  });
  if (edgeId === null) throw new Error('Shared edge not seeded');
  await crossBoxEdgesOf({
    work: (crossBoxEdges) =>
      crossBoxEdges.insertEdgeOrigins({ edgeId, sourceIds: [alphaSourceId, betaSourceId], windowSha256: SHARED_WINDOW_SHA256 }),
  });
  await crossBoxEdgesOf({ work: (crossBoxEdges) => crossBoxEdges.normalizeOrigins() });
  const careerBoxId = await boxIdOf({ slug: CAREER.slug });
  const copyId = await crossBoxEdgesOf({
    work: (crossBoxEdges) => crossBoxEdges.edgeIdIn({ validFrom: SHARED_EDGE_VALID_FROM, boxId: careerBoxId }),
  });
  if (copyId === null) throw new Error('Box B copy not created');
  const reviewed = await callTool({
    token: await ownerTokenOf(),
    name: Tool.ReviewRelationship,
    args: { edgeId: copyId, verdict: FactStatus.Accepted },
  });
  expect(toolError(reviewed)).toBeNull();
}

describe('the copy of an edge cited across boxes carries no text from box A', () => {
  beforeEach(seedAlphaEdgeCitedFromCareer);

  it('the box B copy has no box A label or evidence, and the box A row keeps them', async () => {
    const rows = await crossBoxEdgesOf({ work: (crossBoxEdges) => crossBoxEdges.edgeTexts({ validFrom: SHARED_EDGE_VALID_FROM }) });
    expect(rows).toEqual([
      { slug: CAREER.slug, label: null, evidence: null },
      { slug: CLIENT.slug, label: SECRET_LINK_MARKER, evidence: SECRET_LINK_MARKER },
    ]);
  });

  it.each([
    ['neighbors of the shared person', Tool.Neighbors, { entity: 'Marta Dias', limit: SEARCH_LIMIT }],
    [
      'relationship timeline of the shared pair',
      Tool.RelationshipTimeline,
      { entity: 'Marta Dias', other: 'Paulo Reis', limit: SEARCH_LIMIT },
    ],
  ] as const)('a box B grant reads %s with no box A label or evidence', async (_label, name, args) => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CAREER.slug],
      name,
      args,
    });
    expect(toolError(response)).toBeNull();
    expect(leaksOf({ response, markers: [SECRET_LINK_MARKER] })).toEqual([]);
  });

  it.each([
    ['neighbors of the shared person', Tool.Neighbors, { entity: 'Marta Dias', limit: SEARCH_LIMIT }],
    [
      'relationship timeline of the shared pair',
      Tool.RelationshipTimeline,
      { entity: 'Marta Dias', other: 'Paulo Reis', limit: SEARCH_LIMIT },
    ],
  ] as const)('control: a grant for box A and B reads the box A label in %s', async (_label, name, args) => {
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Owner,
      allowedBoxes: [CLIENT.slug, CAREER.slug],
      name,
      args,
    });
    expect(leaksOf({ response, markers: [SECRET_LINK_MARKER] })).toEqual([SECRET_LINK_MARKER]);
  });
});
