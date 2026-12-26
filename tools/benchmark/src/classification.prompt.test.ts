import { Domain, MediaType, Sensitivity } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { buildSystemInstruction, buildUserMessage } from './prompts/classification.prompt';
import { PERSONA } from './persona';

describe('buildSystemInstruction', () => {
  it('has the requested XML sections', () => {
    const instruction = buildSystemInstruction();
    ['role', 'task', 'rules', 'examples', 'output'].forEach((section) => {
      expect(instruction).toContain(`<${section}>`);
      expect(instruction).toContain(`</${section}>`);
    });
  });

  it('lists every domain and sensitivity of the contract', () => {
    const instruction = buildSystemInstruction();
    Object.values(Domain).forEach((domain) => expect(instruction).toContain(domain));
    Object.values(Sensitivity).forEach((sensitivity) => expect(instruction).toContain(sensitivity));
  });

  it('does not use real personas in the examples', () => {
    const instruction = buildSystemInstruction();
    expect(instruction).not.toContain('Rafael');
    expect(instruction).not.toContain('Juliana');
  });
});

describe('buildUserMessage', () => {
  it('sends each item with id and media type and the alias list', () => {
    const message = buildUserMessage({
      people: PERSONA.people,
      items: [{ id: 'item-a', mediaType: MediaType.Note, text: 'Bruninho confirma' }],
    });
    expect(message).toContain('<item id="item-a" tipo="note">');
    expect(message).toContain('Bruninho confirma');
    expect(message).toContain('Bruninho');
    expect(message).toContain('Bruno Tavares');
  });
});
