import { describe, expect, it } from 'vitest';
import { RelationKind } from './contract';
import { EntityDecisionKind, existingEdgeOf, resolveEntityDecisionOf } from './edge-resolution';

const HELENA = { entityId: 1, names: ['Helena Prado'], similarity: 1 };

describe('entity resolution', () => {
  it('attaches to the one entity whose name or alias matches exactly', () => {
    const decision = resolveEntityDecisionOf({ name: 'helena prado', ownerEntityId: 9, candidates: [HELENA] });
    expect(decision).toEqual({ kind: EntityDecisionKind.Attach, entityId: 1 });
  });

  it('attaches the alias to its entity', () => {
    const candidates = [{ entityId: 2, names: ['Brisa Tecnologia', 'Brisa'], similarity: 1 }];
    expect(resolveEntityDecisionOf({ name: 'Brisa', ownerEntityId: 9, candidates })).toEqual({
      kind: EntityDecisionKind.Attach,
      entityId: 2,
    });
  });

  it('proposes a merge when two entities match the name exactly', () => {
    const candidates = [
      { entityId: 3, names: ['Ana Souza'], similarity: 1 },
      { entityId: 4, names: ['Ana Souza'], similarity: 1 },
    ];
    expect(resolveEntityDecisionOf({ name: 'Ana Souza', ownerEntityId: 9, candidates })).toEqual({
      kind: EntityDecisionKind.Propose,
      entityIds: [3, 4],
    });
  });

  it('proposes a merge for a similar name, never attaches it, so a false merge cannot happen silently', () => {
    const candidates = [{ entityId: 5, names: ['Ana Souza Lima'], similarity: 0.97 }];
    expect(resolveEntityDecisionOf({ name: 'Ana Souza', ownerEntityId: 9, candidates })).toEqual({
      kind: EntityDecisionKind.Propose,
      entityIds: [5],
    });
  });

  it('creates an entity for a name that no candidate resembles', () => {
    const candidates = [{ entityId: 6, names: ['Bruno Lima'], similarity: 0.12 }];
    expect(resolveEntityDecisionOf({ name: 'Ana Souza', ownerEntityId: 9, candidates })).toEqual({ kind: EntityDecisionKind.Create });
  });

  it('maps the owner alias to the owner entity', () => {
    expect(resolveEntityDecisionOf({ name: 'Dono', ownerEntityId: 9, candidates: [] })).toEqual({
      kind: EntityDecisionKind.Attach,
      entityId: 9,
    });
  });

  it('creates an entity for the owner alias when the owner has no entity yet', () => {
    expect(resolveEntityDecisionOf({ name: 'dono', ownerEntityId: null, candidates: [] })).toEqual({ kind: EntityDecisionKind.Create });
  });

  describe('same person or different person, with fictional pairs', () => {
    const pairs: { name: string; existing: string; similarity: number; expected: EntityDecisionKind }[] = [
      { name: 'Helena Prado', existing: 'Helena Prado Lemos', similarity: 0.96, expected: EntityDecisionKind.Propose },
      { name: 'Tomás Ribeiro', existing: 'Tomas Ribeiro', similarity: 0.99, expected: EntityDecisionKind.Attach },
      { name: 'Helena Prado', existing: 'Heloísa Prado', similarity: 0.78, expected: EntityDecisionKind.Create },
      { name: 'Bruno Lima', existing: 'Bruna Lima', similarity: 0.9, expected: EntityDecisionKind.Propose },
      { name: 'Clara Nunes', existing: 'Carlos Dias', similarity: 0.3, expected: EntityDecisionKind.Create },
    ];
    it.each(pairs)('$name against $existing at $similarity', ({ name, existing, similarity, expected }) => {
      const decision = resolveEntityDecisionOf({ name, ownerEntityId: 9, candidates: [{ entityId: 7, names: [existing], similarity }] });
      expect(decision.kind).toBe(expected);
    });
  });
});

describe('edge merge', () => {
  const edges = [{ id: 11, fromEntityId: 1, toEntityId: 2, relation: RelationKind.MemberOf }];

  it('finds the existing edge for the same direction and relation', () => {
    expect(existingEdgeOf({ edges, proposed: { fromEntityId: 1, toEntityId: 2, relation: RelationKind.MemberOf } })).toBe(11);
  });

  it('finds the reverse direction of a symmetric relation', () => {
    const spouses = [{ id: 12, fromEntityId: 1, toEntityId: 2, relation: RelationKind.Spouse }];
    expect(existingEdgeOf({ edges: spouses, proposed: { fromEntityId: 2, toEntityId: 1, relation: RelationKind.Spouse } })).toBe(12);
  });

  it('finds nothing for the reverse direction or another relation', () => {
    expect(existingEdgeOf({ edges, proposed: { fromEntityId: 2, toEntityId: 1, relation: RelationKind.MemberOf } })).toBeNull();
    expect(existingEdgeOf({ edges, proposed: { fromEntityId: 1, toEntityId: 2, relation: RelationKind.WorksAt } })).toBeNull();
  });
});
