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
    'every source with strong hits',
    'order newest',
    'the newest and the previous one',
    'cite the source titles and dates',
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
