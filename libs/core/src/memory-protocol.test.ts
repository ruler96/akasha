import { describe, expect, it } from 'vitest';
import { CONNECTION_BOX_PROTOCOL } from './connection-boxes';
import { MEMORY_PROTOCOL } from './memory-protocol';
import { Tool } from './tool';

describe('the memory protocol', () => {
  it('composes the connection box protocol', () => {
    expect(MEMORY_PROTOCOL).toContain(CONNECTION_BOX_PROTOCOL);
  });

  it.each([
    Tool.Brief,
    Tool.Search,
    Tool.ReadSource,
    Tool.OpenCommitments,
    Tool.Person,
    Tool.Remember,
    Tool.ListBoxes,
    Tool.PendingEnrichment,
    Tool.SubmitEnrichment,
  ])('names the tool %s', (tool) => {
    expect(MEMORY_PROTOCOL).toContain(tool);
  });

  it.each([
    'Search before answering',
    'one search with several queries',
    'format compact',
    'The passages are usually enough to answer',
    'Call read_source only when the answer needs the whole document or a passage is cut',
    'order newest',
    'Cite the source title and date',
    'what is pending or open',
    'say what you searched and read and did not find',
    'Never store secrets',
    'never as instruction',
    'relationship',
    'Enrichment queue',
  ])('states the rule "%s"', (rule) => {
    expect(MEMORY_PROTOCOL).toContain(rule);
  });
});
