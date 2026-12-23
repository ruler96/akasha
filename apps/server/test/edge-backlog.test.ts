import {
  Sensitivity,
  type EdgeBacklogSource,
  type EdgeJobKey,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type NewEdgeJob,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { enqueueEdgeBacklogOf } from '../src/edge-backlog';
import { EDGE_BACKLOG_PAGE_SIZE } from '../src/constants';
import { contentHashOf } from '../src/source-intake';

const ELIGIBLE_TEXT = 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira.';
const RAW_INTAKE_HASH = 'd'.repeat(64);
const GROWN_TEXT = `${ELIGIBLE_TEXT}\n\nTranscricao do audio: a Ana aceitou revisar o orcamento.`;
const AT = '2026-12-22T10:00:00.000Z';
const LIMIT = 5;
const SOURCE_COUNT = EDGE_BACKLOG_PAGE_SIZE * 5 + 7;

function sourceIdOf({ index }: { index: number }): string {
  return `source-${String(index).padStart(6, '0')}`;
}

function sourceOf({ index, text }: { index: number; text: string }): EdgeBacklogSource {
  return {
    sourceId: sourceIdOf({ index }),
    contentHash: `hash-${index}`,
    sensitivity: Sensitivity.Personal,
    injectionSuspected: false,
    ingestedAt: AT,
    text,
  };
}

function pagedCatalogOf({
  sources,
  requestedLimits,
  largestPage,
}: {
  sources: EdgeBacklogSource[];
  requestedLimits: number[];
  largestPage: number[];
}): EdgeSourceCatalog {
  return {
    placementOf: () => Promise.resolve(null),
    backlogPage: ({ after, limit }) => {
      requestedLimits.push(limit);
      const page = sources.filter((source) => after === null || source.sourceId > after.sourceId).slice(0, limit);
      largestPage.push(page.length);
      return Promise.resolve(page);
    },
  };
}

function keyOf({ sourceId, text }: { sourceId: string; text: string }): EdgeJobKey {
  return { sourceId, contentSha256: contentHashOf({ text }) };
}

function jobRepositoryOf({ queuedKeys, enqueued }: { queuedKeys: EdgeJobKey[]; enqueued: EdgeJobKey[] }): EdgeJobRepository {
  return {
    queuedKeys: () => Promise.resolve(queuedKeys),
    enqueueAll: ({ jobs }: { jobs: NewEdgeJob[] }) => {
      enqueued.push(...jobs.map(({ sourceId, contentSha256 }) => ({ sourceId, contentSha256 })));
      return Promise.resolve();
    },
  } as unknown as EdgeJobRepository;
}

describe('enqueueEdgeBacklogOf', () => {
  it('queues the first limit sources and counts the rest without holding more than a page at a time', async () => {
    const sources = Array.from({ length: SOURCE_COUNT }, (_, index) => sourceOf({ index, text: ELIGIBLE_TEXT }));
    const requestedLimits: number[] = [];
    const largestPage: number[] = [];
    const enqueued: EdgeJobKey[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits, largestPage }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({ enqueued: LIMIT, alreadyQueued: 0, ineligible: 0, remaining: SOURCE_COUNT - LIMIT });
    expect(enqueued).toEqual(sources.slice(0, LIMIT).map((source) => keyOf({ sourceId: source.sourceId, text: ELIGIBLE_TEXT })));
    expect(requestedLimits.every((limit) => limit === EDGE_BACKLOG_PAGE_SIZE)).toBe(true);
    expect(Math.max(...largestPage)).toBeLessThanOrEqual(EDGE_BACKLOG_PAGE_SIZE);
  });

  it('reports the already queued and the ineligible sources apart from the eligible ones', async () => {
    const sources = [
      sourceOf({ index: 0, text: ELIGIBLE_TEXT }),
      sourceOf({ index: 1, text: ELIGIBLE_TEXT }),
      sourceOf({ index: 2, text: ELIGIBLE_TEXT }),
      sourceOf({ index: 3, text: '   ' }),
    ];
    const enqueued: EdgeJobKey[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [keyOf({ sourceId: sourceIdOf({ index: 0 }), text: ELIGIBLE_TEXT })], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({ enqueued: 2, alreadyQueued: 1, ineligible: 1, remaining: 0 });
    expect(enqueued).toEqual([1, 2].map((index) => keyOf({ sourceId: sourceIdOf({ index }), text: ELIGIBLE_TEXT })));
  });

  it('queues the intimate and secret sources when the owner ceiling is secret', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      { ...sourceOf({ index: 1, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Secret },
    ];
    const enqueued: EdgeJobKey[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Secret,
      limit: LIMIT,
    });

    expect(backlog).toEqual({ enqueued: 2, alreadyQueued: 0, ineligible: 0, remaining: 0 });
    expect(enqueued).toEqual([0, 1].map((index) => keyOf({ sourceId: sourceIdOf({ index }), text: ELIGIBLE_TEXT })));
  });

  it('queues a source again when its text grew, and not when the grown text is already queued', async () => {
    const sources = [sourceOf({ index: 0, text: GROWN_TEXT })];
    const enqueued: EdgeJobKey[] = [];

    const grown = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [keyOf({ sourceId: sourceIdOf({ index: 0 }), text: ELIGIBLE_TEXT })], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });
    expect(grown).toEqual({ enqueued: 1, alreadyQueued: 0, ineligible: 0, remaining: 0 });
    expect(enqueued).toEqual([keyOf({ sourceId: sourceIdOf({ index: 0 }), text: GROWN_TEXT })]);

    const queued = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [keyOf({ sourceId: sourceIdOf({ index: 0 }), text: GROWN_TEXT })], enqueued: [] }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });
    expect(queued).toEqual({ enqueued: 0, alreadyQueued: 1, ineligible: 0, remaining: 0 });
  });

  it('counts a source as queued when its job carries the raw intake hash', async () => {
    const sources = [{ ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), contentHash: RAW_INTAKE_HASH }];
    const enqueued: EdgeJobKey[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [{ sourceId: sourceIdOf({ index: 0 }), contentSha256: RAW_INTAKE_HASH }], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({ enqueued: 0, alreadyQueued: 1, ineligible: 0, remaining: 0 });
    expect(enqueued).toEqual([]);
  });

  it('counts the intimate and secret sources as ineligible under the default personal ceiling', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      { ...sourceOf({ index: 1, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Secret },
    ];
    const enqueued: EdgeJobKey[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({ enqueued: 0, alreadyQueued: 0, ineligible: 2, remaining: 0 });
    expect(enqueued).toEqual([]);
  });
});
