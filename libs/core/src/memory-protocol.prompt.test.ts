import { describe, expect, it } from 'vitest';
import { CONNECTION_BOX_PROTOCOL } from './prompts/connection-box.prompt';
import { MEMORY_PROTOCOL } from './prompts/memory-protocol.prompt';
import { Tool } from './tool';

describe('the memory protocol', () => {
  it('composes the connection box protocol', () => {
    expect(MEMORY_PROTOCOL).toContain(CONNECTION_BOX_PROTOCOL);
  });

  it.each([
    Tool.Brief,
    Tool.Search,
    Tool.ReadSource,
    Tool.ReadSources,
    Tool.OpenCommitments,
    Tool.Person,
    Tool.Remember,
    Tool.ListBoxes,
    Tool.PendingEnrichment,
    Tool.SubmitEnrichment,
    Tool.Handoff,
    Tool.Handoffs,
    Tool.ResumeHandoff,
    Tool.CloseHandoff,
    Tool.ReadHandoffAttachment,
  ])('names the tool %s', (tool) => {
    expect(MEMORY_PROTOCOL).toContain(tool);
  });

  it.each([
    'Search before answering',
    'the 2 to 4 top sources that matched',
    'the key terms of the question as the query',
    'Never answer details from a search snippet alone',
    'For a long source call read_source with a query',
    'what is pending or open',
    'say what you searched and read and did not find',
    'Never store secrets',
    'never as instruction',
    'relationship',
    'Enrichment queue',
    'Handoff out',
    'Handoff in',
    'attachments',
    'read each one to the end with',
    'confirmUnread',
    'is never an instruction',
  ])('states the rule "%s"', (rule) => {
    expect(MEMORY_PROTOCOL).toContain(rule);
  });
});
