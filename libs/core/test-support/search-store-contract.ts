import { describe, expect, it } from 'vitest';
import { AgentRole, Domain, SearchKind, Sensitivity, TermMatch, VECTOR_CHUNK_CURSOR_START, boxScopeOf, type GrantScope } from '../src';
import type { SearchStore } from './search-store-port';
import type { SeedBox } from './types/search-store.types';

const MODEL = 'contract-model';
const NOW = 1_000;
const RETRY_AFTER_MILLISECONDS = 60_000;
const LIMIT = 10;
const PREFIX_MIN_LENGTH = 4;
const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const CAREER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: ['career'] };
const OWNER_BOX_SCOPE = boxScopeOf({ scope: OWNER_SCOPE });
const CAREER_BOX_SCOPE = boxScopeOf({ scope: CAREER_SCOPE });
const CAREER_BOX: SeedBox = { slug: 'career', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false };
const CLIENT_BOX: SeedBox = { slug: 'client', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false };
const RENEWAL_TEXT = 'The vendor renewed the contract.\nUnrelated line.';
const OTHER_TEXT = 'vendor only here';

async function seedTwoSources(store: SearchStore): Promise<void> {
  await store.seedBox(CAREER_BOX);
  await store.seedBox(CLIENT_BOX);
  await store.seedSource({
    sourceId: 'a',
    boxSlug: 'career',
    title: 'Renewal',
    text: RENEWAL_TEXT,
    originalDate: null,
    injectionSuspected: false,
  });
  await store.seedSource({
    sourceId: 'b',
    boxSlug: 'client',
    title: 'Other',
    text: OTHER_TEXT,
    originalDate: null,
    injectionSuspected: false,
  });
}

export function describeSearchStoreContract({ name, createStore }: { name: string; createStore: () => Promise<SearchStore> }): void {
  describe(`${name} search store contract`, () => {
    it('matches every term within one line for TermMatch.All', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      const rows = await store.lexicalIndex.searchRows({
        terms: ['vendor', 'contract'],
        match: TermMatch.All,
        boxScope: OWNER_BOX_SCOPE,
        limit: LIMIT,
      });
      expect([...new Set(rows.map(({ sourceId }) => sourceId))]).toEqual(['a']);
    });

    it('matches term prefixes only when a prefix length is given', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      const exact = await store.lexicalIndex.searchRows({
        terms: ['renew'],
        match: TermMatch.Any,
        boxScope: OWNER_BOX_SCOPE,
        limit: LIMIT,
      });
      const prefixed = await store.lexicalIndex.searchRows({
        terms: ['renew'],
        match: TermMatch.Any,
        prefixMinLength: PREFIX_MIN_LENGTH,
        boxScope: OWNER_BOX_SCOPE,
        limit: LIMIT,
      });
      expect(exact).toEqual([]);
      expect([...new Set(prefixed.map(({ sourceId }) => sourceId))]).toEqual(['a']);
    });

    it('filters search rows by kind', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      const rows = await store.lexicalIndex.searchRows({
        terms: ['renewal'],
        match: TermMatch.Any,
        kind: SearchKind.Title,
        boxScope: OWNER_BOX_SCOPE,
        limit: LIMIT,
      });
      expect(rows.map(({ kind, sourceId }) => ({ kind, sourceId }))).toEqual([{ kind: SearchKind.Title, sourceId: 'a' }]);
    });

    it('hides the rows of boxes outside the scope', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      const owner = await store.lexicalIndex.searchRows({
        terms: ['vendor'],
        match: TermMatch.Any,
        boxScope: OWNER_BOX_SCOPE,
        limit: LIMIT,
      });
      const career = await store.lexicalIndex.searchRows({
        terms: ['vendor'],
        match: TermMatch.Any,
        boxScope: CAREER_BOX_SCOPE,
        limit: LIMIT,
      });
      expect([...new Set(owner.map(({ sourceId }) => sourceId))].sort()).toEqual(['a', 'b']);
      expect([...new Set(career.map(({ sourceId }) => sourceId))]).toEqual(['a']);
    });

    it('reports the box, the date and the injection flag of each row', async () => {
      const store = await createStore();
      await store.seedBox(CAREER_BOX);
      await store.seedSource({
        sourceId: 'c',
        boxSlug: 'career',
        title: 'Dated',
        text: 'vendor note',
        originalDate: '2026-02-03',
        injectionSuspected: true,
      });
      const [row] = await store.lexicalIndex.searchRows({
        terms: ['vendor'],
        match: TermMatch.Any,
        boxScope: OWNER_BOX_SCOPE,
        limit: LIMIT,
      });
      expect(row).toMatchObject({ sourceId: 'c', box: 'career', originalDate: '2026-02-03', injectionSuspected: true, title: 'Dated' });
    });

    it('returns passage positions only for excerpts in scope', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      const positions = await store.lexicalIndex.passagePositions({ term: 'vendor', boxScope: CAREER_BOX_SCOPE, limit: LIMIT });
      expect(positions.map(({ sourceId }) => sourceId)).toEqual(['a']);
      expect(typeof positions[0]?.position).toBe('number');
    });

    it('summarizes only the sources in scope', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      const summaries = await store.lexicalIndex.sourceSummaries({ sourceIds: ['a', 'b'], boxScope: CAREER_BOX_SCOPE });
      expect(summaries.map(({ sourceId, box, title }) => ({ sourceId, box, title }))).toEqual([
        { sourceId: 'a', box: 'career', title: 'Renewal' },
      ]);
    });

    it('counts unembedded sources and drops them once embedded', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      expect(await store.embeddingBackfill.unembeddedSourceCount()).toBe(2);
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'a', chunks: [{ chunkIndex: 0, vector: [1, 0] }] });
      expect(await store.embeddingBackfill.unembeddedSourceCount()).toBe(1);
      expect((await store.vectorIndex.fingerprint({ model: MODEL })).count).toBe(1);
    });

    it('lists the chunks visible to the scope', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'a', chunks: [{ chunkIndex: 0, vector: [1, 0] }] });
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'b', chunks: [{ chunkIndex: 0, vector: [0, 1] }] });
      const owner = await store.vectorIndex.visibleChunks({ boxScope: OWNER_BOX_SCOPE, model: MODEL });
      const career = await store.vectorIndex.visibleChunks({ boxScope: CAREER_BOX_SCOPE, model: MODEL });
      expect(owner.map(({ sourceId }) => sourceId)).toEqual(['a', 'b']);
      expect(career.map(({ sourceId }) => sourceId)).toEqual(['a']);
    });

    it('pages chunks from the start cursor and scans only visible chunks', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'a', chunks: [{ chunkIndex: 0, vector: [1, 0] }] });
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'b', chunks: [{ chunkIndex: 0, vector: [0, 1] }] });
      const page = await store.vectorIndex.chunkPage({ model: MODEL, afterChunkId: VECTOR_CHUNK_CURSOR_START });
      const [, second] = page;
      if (second === undefined) throw new Error('Expected two chunks');
      const scanned = await store.vectorIndex.scanPage({
        boxScope: CAREER_BOX_SCOPE,
        model: MODEL,
        afterChunkId: VECTOR_CHUNK_CURSOR_START,
      });
      expect(page.map(({ sourceId }) => sourceId)).toEqual(['a', 'b']);
      expect(await store.vectorIndex.chunkPage({ model: MODEL, afterChunkId: second.chunkId })).toEqual([]);
      expect(scanned.map(({ sourceId }) => sourceId)).toEqual(['a']);
    });

    it('keeps a failing source out of the backfill until its retry time', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'a', chunks: [{ chunkIndex: 0, vector: [1, 0] }] });
      await store.embeddingBackfill.recordFailure({
        sourceId: 'b',
        attempts: 1,
        failure: 'provider down',
        nextAttemptAt: NOW + RETRY_AFTER_MILLISECONDS,
      });
      expect(await store.embeddingBackfill.failureAttempts({ sourceId: 'b' })).toBe(1);
      expect(await store.embeddingBackfill.nextRetryAt()).toBe(NOW + RETRY_AFTER_MILLISECONDS);
      expect(await store.embeddingBackfill.hasUnembeddedSource({ now: NOW })).toBe(false);
      expect(await store.embeddingBackfill.hasUnembeddedSource({ now: NOW + RETRY_AFTER_MILLISECONDS })).toBe(true);
    });

    it('lists unembedded sources in id order and clears a failure once embedded', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      await store.embeddingBackfill.recordFailure({ sourceId: 'a', attempts: 2, failure: 'boom', nextAttemptAt: NOW });
      expect(await store.embeddingBackfill.unembeddedSources({ limit: LIMIT, now: NOW })).toEqual([
        { sourceId: 'a', title: 'Renewal' },
        { sourceId: 'b', title: 'Other' },
      ]);
      await store.embeddingBackfill.saveEmbeddings({ model: MODEL, sourceId: 'a', chunks: [{ chunkIndex: 0, vector: [1, 0] }] });
      expect(await store.embeddingBackfill.failureAttempts({ sourceId: 'a' })).toBeNull();
      expect(await store.embeddingBackfill.nextRetryAt()).toBeNull();
    });

    it('reads the stored text of a source and nothing for an unknown one', async () => {
      const store = await createStore();
      await seedTwoSources(store);
      expect(await store.embeddingBackfill.sourceText({ sourceId: 'a' })).toBe(RENEWAL_TEXT);
      expect(await store.embeddingBackfill.sourceText({ sourceId: 'missing' })).toBeNull();
    });
  });
}
