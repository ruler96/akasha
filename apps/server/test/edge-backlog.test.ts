import {
  EdgeEligibility,
  Sensitivity,
  type EdgeBacklogSource,
  type EdgeIneligibility,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type NewEdgeJob,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { enqueueEdgeBacklogOf } from '../src/edge-backlog';
import { EDGE_BACKLOG_PAGE_SIZE } from '../src/constants';

const ELIGIBLE_TEXT = 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira.';
const AT = '2026-12-22T10:00:00.000Z';
const LIMIT = 5;
const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
  [EdgeEligibility.InjectionSuspected]: 0,
  [EdgeEligibility.CodeShaped]: 0,
  [EdgeEligibility.TemplatePlaceholder]: 0,
  [EdgeEligibility.TechnicalSpec]: 0,
};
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

function jobRepositoryOf({ queuedIds, enqueued }: { queuedIds: string[]; enqueued: string[] }): EdgeJobRepository {
  return {
    queuedSourceIds: () => Promise.resolve(queuedIds),
    enqueueAll: ({ jobs }: { jobs: NewEdgeJob[] }) => {
      enqueued.push(...jobs.map((job) => job.sourceId));
      return Promise.resolve();
    },
  } as unknown as EdgeJobRepository;
}

describe('enqueueEdgeBacklogOf', () => {
  it('queues the first limit sources and counts the rest without holding more than a page at a time', async () => {
    const sources = Array.from({ length: SOURCE_COUNT }, (_, index) => sourceOf({ index, text: ELIGIBLE_TEXT }));
    const requestedLimits: number[] = [];
    const largestPage: number[] = [];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits, largestPage }),
      edgeJobs: jobRepositoryOf({ queuedIds: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({
      enqueued: LIMIT,
      alreadyQueued: 0,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: SOURCE_COUNT - LIMIT,
    });
    expect(enqueued).toEqual(sources.slice(0, LIMIT).map((source) => source.sourceId));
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
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedIds: [sourceIdOf({ index: 0 })], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({
      enqueued: 2,
      alreadyQueued: 1,
      ineligible: 1,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.EmptyText]: 1 },
      remaining: 0,
    });
    expect(enqueued).toEqual([sourceIdOf({ index: 1 }), sourceIdOf({ index: 2 })]);
  });

  it('queues the intimate and secret sources when the owner ceiling is secret', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      { ...sourceOf({ index: 1, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Secret },
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedIds: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Secret,
      limit: LIMIT,
    });

    expect(backlog).toEqual({ enqueued: 2, alreadyQueued: 0, ineligible: 0, ineligibleByReason: NO_INELIGIBLE, remaining: 0 });
    expect(enqueued).toEqual([sourceIdOf({ index: 0 }), sourceIdOf({ index: 1 })]);
  });

  it('counts the intimate and secret sources as ineligible under the default personal ceiling', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      { ...sourceOf({ index: 1, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Secret },
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedIds: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({
      enqueued: 0,
      alreadyQueued: 0,
      ineligible: 2,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.AboveCeiling]: 2 },
      remaining: 0,
    });
    expect(enqueued).toEqual([]);
  });

  it('counts the ineligible sources by the reason each one is out', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: '   ' }) },
      { ...sourceOf({ index: 1, text: 'export const x = 1;\nimport { y } from "./z";' }) },
      { ...sourceOf({ index: 2, text: ELIGIBLE_TEXT }), injectionSuspected: true },
      { ...sourceOf({ index: 3, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      sourceOf({ index: 4, text: ELIGIBLE_TEXT }),
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedIds: [], enqueued }),
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
    });

    expect(backlog).toEqual({
      enqueued: 1,
      alreadyQueued: 0,
      ineligible: 4,
      ineligibleByReason: {
        ...NO_INELIGIBLE,
        [EdgeEligibility.EmptyText]: 1,
        [EdgeEligibility.CodeShaped]: 1,
        [EdgeEligibility.InjectionSuspected]: 1,
        [EdgeEligibility.AboveCeiling]: 1,
      },
      remaining: 0,
    });
    expect(enqueued).toEqual([sourceIdOf({ index: 4 })]);
  });
});
