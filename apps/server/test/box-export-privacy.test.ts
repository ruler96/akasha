import { AgentRole, ConnectionBoxMode, Domain, RelationKind, Sensitivity, Tool } from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { OWNER_SELECTION_LIMITED_MESSAGE } from '../src/constants';
import { callTool, obtainToken, toolContent, toolError, toolText } from './client';
import { primaryOwner } from './owners';

const CLIENT = { slug: 'work-secret', domain: Domain.Work, sensitivity: Sensitivity.Secret };
const CAREER = { slug: 'work-personal', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const SEARCH_LIMIT = 50;
const BOX_A_MARKERS = ['ALPHA_SECRET', 'Carolina Alpha', CLIENT.slug, 'work secret'];
const BOX_A_CANONICAL_NAME = 'Marta Dias';

type EntityOutcome = { entity: { entityId: number; name: string } };

async function ownerTokenOf(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function rememberIn({
  token,
  box,
  text,
  classification,
}: {
  token: string;
  box: typeof CLIENT;
  text: string;
  classification: Record<string, unknown>;
}): Promise<void> {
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
}

async function entityIdOf({ token, name }: { token: string; name: string }): Promise<number> {
  const response = await callTool({ token, name: Tool.Person, args: { name, limit: SEARCH_LIMIT } });
  expect(toolError(response)).toBeNull();
  return (toolContent(response) as EntityOutcome).entity.entityId;
}

async function connectionOnlyTo({ box }: { box: typeof CLIENT }): Promise<string> {
  const token = await ownerTokenOf();
  const response = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.Selected, boxes: [box.slug] } });
  expect(toolError(response)).toBeNull();
  return token;
}

beforeEach(async () => {
  const token = await ownerTokenOf();
  await rememberIn({
    token,
    box: CLIENT,
    text: 'Marta Dias owns the alpha account',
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
  await rememberIn({
    token,
    box: CAREER,
    text: 'Marta D. leads the roadmap review',
    classification: {
      people: [
        { canonical: 'Marta D.', mention: 'Marta D.' },
        { canonical: 'Paulo Reis', mention: 'Paulo' },
      ],
      dates: [],
      commitments: [{ who: 'Marta D.', what: 'Send the roadmap', due: '2099-01-01' }],
      facts: [{ subject: 'Marta D.', predicate: 'role', object: 'product lead', validFrom: '2026-01-01', confidence: 0.9 }],
      relationships: [
        {
          from: 'Marta D.',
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
});

describe('a box B connection reads box B and never box A', () => {
  it('export is refused on a connection limited to box B, and search shows box B only', async () => {
    const token = await connectionOnlyTo({ box: CAREER });
    const exported = await callTool({ token, name: Tool.ExportRecords, args: { limit: SEARCH_LIMIT } });
    expect(exported.result?.isError).toBe(true);
    expect(toolText(exported)).toContain(OWNER_SELECTION_LIMITED_MESSAGE);
    const searched = await callTool({ token, name: Tool.Search, args: { terms: ['roadmap'], limit: SEARCH_LIMIT } });
    expect(toolError(searched)).toBeNull();
    const reads = JSON.stringify(searched);
    expect(reads).toContain('roadmap');
    expect(BOX_A_MARKERS.filter((marker) => reads.includes(marker))).toEqual([]);
  });

  it('after box A and box B are linked, a box B connection cannot resolve the box A name and reads its own name', async () => {
    const token = await ownerTokenOf();
    const linked = await callTool({
      token,
      name: Tool.LinkIdentity,
      args: {
        entityAId: await entityIdOf({ token, name: BOX_A_CANONICAL_NAME }),
        entityBId: await entityIdOf({ token, name: 'Marta D.' }),
      },
    });
    expect(toolError(linked)).toBeNull();
    const boxBToken = await connectionOnlyTo({ box: CAREER });
    const ownName = await callTool({ token: boxBToken, name: Tool.Person, args: { name: 'Marta D.', limit: SEARCH_LIMIT } });
    expect(toolError(ownName)).toBeNull();
    expect(JSON.stringify(ownName)).toContain('Marta D.');
    const boxAName = await callTool({ token: boxBToken, name: Tool.Person, args: { name: BOX_A_CANONICAL_NAME, limit: SEARCH_LIMIT } });
    expect(toolError(boxAName)).not.toBeNull();
    expect(JSON.stringify(boxAName)).not.toContain(BOX_A_CANONICAL_NAME);
  });
});

describe('strict: box B holds only "Marta D." and box A content never shows in a box B read', () => {
  it('after the link, "Marta D." resolves to exactly "Marta D." and no box B read carries "Marta Dias"', async () => {
    const token = await ownerTokenOf();
    const linked = await callTool({
      token,
      name: Tool.LinkIdentity,
      args: {
        entityAId: await entityIdOf({ token, name: BOX_A_CANONICAL_NAME }),
        entityBId: await entityIdOf({ token, name: 'Marta D.' }),
      },
    });
    expect(toolError(linked)).toBeNull();
    const boxBToken = await connectionOnlyTo({ box: CAREER });
    const person = await callTool({ token: boxBToken, name: Tool.Person, args: { name: 'Marta D.', limit: SEARCH_LIMIT } });
    expect(toolError(person)).toBeNull();
    expect((toolContent(person) as EntityOutcome).entity.name).toBe('Marta D.');
    const reads = await Promise.all([
      callTool({ token: boxBToken, name: Tool.Person, args: { name: 'Marta D.', limit: SEARCH_LIMIT } }),
      callTool({ token: boxBToken, name: Tool.Neighbors, args: { entity: 'Marta D.', limit: SEARCH_LIMIT } }),
      callTool({ token: boxBToken, name: Tool.IdentityOf, args: { box: CAREER.slug, entity: 'Marta D.' } }),
      callTool({ token: boxBToken, name: Tool.Search, args: { terms: ['Marta'], limit: SEARCH_LIMIT } }),
      callTool({ token: boxBToken, name: Tool.Brief, args: {} }),
      callTool({ token: boxBToken, name: Tool.Timeline, args: { entity: 'Marta D.', limit: SEARCH_LIMIT } }),
    ]);
    reads.forEach((read) => {
      expect(toolError(read)).toBeNull();
      expect(JSON.stringify(read)).not.toContain(BOX_A_CANONICAL_NAME);
    });
  });
});
