import { describe, expect, it } from 'vitest';
import { AgentRole, boxScopeOf, Domain, SearchStrategy, searchSources, Sensitivity } from '../src';
import { memorySearchStore } from '../test-support';

const LIMIT = 10;
const OWNER_SCOPE = { role: AgentRole.Owner, allowedBoxes: null };
const CAREER_BOX = { slug: 'career', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false };

async function seededStore() {
  const store = memorySearchStore();
  await store.seedBox(CAREER_BOX);
  await store.seedSource({
    sourceId: 'strict-a',
    boxSlug: 'career',
    title: 'Plan',
    text: 'vendor contract signed',
    originalDate: null,
    injectionSuspected: false,
  });
  await store.seedSource({
    sourceId: 'strict-b',
    boxSlug: 'career',
    title: 'Plan',
    text: 'vendor contract renewed',
    originalDate: null,
    injectionSuspected: false,
  });
  await store.seedSource({
    sourceId: 'strict-c',
    boxSlug: 'career',
    title: 'Plan',
    text: 'contract with the vendor',
    originalDate: null,
    injectionSuspected: false,
  });
  await store.seedSource({
    sourceId: 'partial',
    boxSlug: 'career',
    title: 'Note',
    text: 'vendor only',
    originalDate: null,
    injectionSuspected: false,
  });
  return store;
}

describe('search sources over the memory store', () => {
  it('answers with every term matched when enough sources match them all', async () => {
    const store = await seededStore();
    const outcome = await searchSources({
      lexicalIndex: store.lexicalIndex,
      terms: ['vendor', 'contract'],
      boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
      limit: 3,
    });
    expect(outcome.strategy).toBe(SearchStrategy.AllTerms);
    expect(outcome.sources.map(({ sourceId }) => sourceId).sort()).toEqual(['strict-a', 'strict-b', 'strict-c']);
  });

  it('falls back to any term with prefixes when no source matches every term', async () => {
    const store = memorySearchStore();
    await store.seedBox(CAREER_BOX);
    await store.seedSource({
      sourceId: 'only-vendor',
      boxSlug: 'career',
      title: 'Note',
      text: 'vendor only',
      originalDate: null,
      injectionSuspected: false,
    });
    const outcome = await searchSources({
      lexicalIndex: store.lexicalIndex,
      terms: ['vendor', 'contract'],
      boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
      limit: LIMIT,
    });
    expect(outcome.strategy).toBe(SearchStrategy.AnyTermPrefix);
    expect(outcome.sources.map(({ sourceId }) => sourceId)).toEqual(['only-vendor']);
  });
});
