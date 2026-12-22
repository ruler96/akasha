import { describe, expect, it } from 'vitest';
import { RelationKind } from '@akasha/core';
import { edgePromptOf } from './edge-extraction.prompt';

describe('edge prompt', () => {
  it('lists every relation the schema accepts and keeps the pt-BR rules and examples', () => {
    const prompt = edgePromptOf();
    Object.values(RelationKind).forEach((relation) => expect(prompt).toContain(relation));
    expect(prompt).toContain('<rules>');
    expect(prompt).toContain('<examples>');
    expect(prompt).toContain('Helena');
    expect(prompt).toContain('JSON: {edges: [{from, relation, label, to, evidence}]}');
  });
});
