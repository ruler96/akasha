import { tmpdir } from 'node:os';
import { AgentRole, Domain, FactStatus, MediaType, RelationKind, RelationshipReview, Sensitivity, Tool } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const CAREER_BOX = { slug: 'carreira', name: 'Carreira', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CAREER_TEXT = 'Marta Dias e Paulo Reis sao amigos da faculdade, e Paulo trabalha com Dora Nunes.';
const MARTA = 'Marta Dias';
const PAULO = 'Paulo Reis';
const PROPOSED_RELATIONSHIP_COUNT = 2;
const NOTHING_ACCEPTED_COUNT = 0;

type Neighbor = { other: string; status: string; reviewedByOwner: boolean };
type Neighbors = { entity: { name: string } | null; neighbors: Neighbor[] };
type Brief = { pending: { proposedRelationships: number; automaticRelationships: number } };

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

function neighborsOf({ entity }: { entity: string }): Promise<Neighbors> {
  return contentOfCall<Neighbors>({ token: owner.accessToken, name: Tool.Neighbors, args: { box: CAREER_BOX.slug, entity } });
}

function briefOf(): Promise<Brief> {
  return contentOfCall<Brief>({ token: owner.accessToken, name: Tool.Brief, args: {} });
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e relationship auto accept' }),
  });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('owner accepts relationships automatically', () => {
  it('shows proposed relationships only after the owner switches to automatic, marks them not reviewed, and idempotent on repeat', async () => {
    await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER_BOX });
    await contentOfCall({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        text: CAREER_TEXT,
        sourceType: MediaType.Note,
        title: 'Carreira',
        model: 'e2e',
        box: CAREER_BOX.slug,
        domain: CAREER_BOX.domain,
        sensitivity: CAREER_BOX.sensitivity,
        classification: {
          people: [MARTA, PAULO, 'Dora Nunes'].map((name) => ({ canonical: name, mention: name })),
          dates: [],
          commitments: [],
          facts: [],
          relationships: [
            {
              from: MARTA,
              relation: RelationKind.Friend,
              to: PAULO,
              label: 'faculdade',
              validFrom: '2024-01-01',
              confidence: 0.9,
              evidence: 'amigos da faculdade',
            },
            {
              from: PAULO,
              relation: RelationKind.WorksWith,
              to: 'Dora Nunes',
              validFrom: '2024-01-01',
              confidence: 0.9,
              evidence: 'trabalha com Dora Nunes',
            },
          ],
        },
      },
    });
    expect((await neighborsOf({ entity: MARTA })).neighbors).toEqual([]);
    expect(await briefOf()).toMatchObject({ pending: { proposedRelationships: PROPOSED_RELATIONSHIP_COUNT, automaticRelationships: 0 } });

    const confirmed = await contentOfCall({
      token: owner.accessToken,
      name: Tool.SetRelationshipReview,
      args: { mode: RelationshipReview.AcceptAutomatically },
    });
    expect(confirmed).toEqual({ mode: RelationshipReview.AcceptAutomatically, acceptedCount: PROPOSED_RELATIONSHIP_COUNT });

    expect((await neighborsOf({ entity: MARTA })).neighbors).toEqual([
      expect.objectContaining({ other: PAULO, status: FactStatus.Accepted, reviewedByOwner: false }),
    ]);
    expect(await briefOf()).toMatchObject({ pending: { proposedRelationships: 0, automaticRelationships: PROPOSED_RELATIONSHIP_COUNT } });

    const repeated = await contentOfCall({
      token: owner.accessToken,
      name: Tool.SetRelationshipReview,
      args: { mode: RelationshipReview.AcceptAutomatically },
    });
    expect(repeated).toEqual({ mode: RelationshipReview.AcceptAutomatically, acceptedCount: NOTHING_ACCEPTED_COUNT });
    expect((await neighborsOf({ entity: PAULO })).neighbors.map((neighbor) => neighbor.other).sort()).toEqual(['Dora Nunes', MARTA]);
    expect(await briefOf()).toMatchObject({ pending: { automaticRelationships: PROPOSED_RELATIONSHIP_COUNT } });
  });
});
