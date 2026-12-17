import {
  auditStatement,
  AuditedTable,
  boxSlugSchema,
  Divergence,
  recentVerificationsStatement,
  Tool,
  unverifiedSourcesStatement,
  verificationRequestCostUsd,
  verifiedSourceStatements,
  verifierDivergences,
  verifyWithJev,
  VERIFY_SOURCES_MAX_COUNT,
  VERIFY_SOURCES_RATE_LIMIT,
  VERIFY_SOURCES_RATE_WINDOW_MS,
  type UnverifiedSource,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { BOX_NOT_FOUND_MESSAGE, findVisibleBox } from './boxes';
import { ACCEPT_SOURCE_IDS_MAX_COUNT, VERIFICATION_RATE_LIMITED_MESSAGE, VERIFICATION_RUNNING_MESSAGE } from './constants';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { identifierSchema } from './schemas';
import { instantBefore, nowInstant } from './time';

const verifyInputSchema = z.object({
  maxSources: z.number().int().min(1).max(VERIFY_SOURCES_MAX_COUNT),
  boxSlug: boxSlugSchema.optional(),
  sourceIds: z.array(identifierSchema).min(1).max(ACCEPT_SOURCE_IDS_MAX_COUNT).optional(),
  cursor: identifierSchema.optional(),
  dryRun: z.boolean().optional(),
  includeUnrecorded: z.boolean().optional(),
});

type VerifyInput = z.infer<typeof verifyInputSchema>;
type SourceVerdict = { isVerified: boolean; isInjection: boolean };

const SOURCE_VERIFIED_DETAIL = 'verified by Jev after storage';

export function registerOwnerVerificationTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope } = context;

  async function verifyStored({ source }: { source: UnverifiedSource }): Promise<SourceVerdict> {
    const decision = await verifyWithJev({ text: source.text, key: context.typesafeKey, language: context.jevLanguage });
    if (decision === null) return { isVerified: false, isInjection: false };
    const stored = (JSON.parse(source.divergences) as string[]).filter((flag) => flag !== Divergence.VerifierUnavailable);
    const flags = verifierDivergences({ decision, domain: source.domain, sensitivity: source.sensitivity });
    const at = nowInstant();
    await database.transaction([
      ...verifiedSourceStatements({
        sourceId: source.sourceId,
        divergences: [...stored, ...flags.filter((flag) => !stored.includes(flag))],
        injectionSuspected: source.injectionSuspected === 1 || decision.injection,
        at,
      }),
      auditStatement({
        role: scope.role,
        action: Tool.VerifySources,
        table: AuditedTable.Sources,
        target: source.sourceId,
        detail: SOURCE_VERIFIED_DETAIL,
        domain: source.domain,
        sensitivity: source.sensitivity,
        boxId: source.boxId,
        at,
      }),
    ]);
    return { isVerified: true, isInjection: decision.injection };
  }

  async function isOverVerificationRate(): Promise<boolean> {
    const since = instantBefore({ milliseconds: VERIFY_SOURCES_RATE_WINDOW_MS });
    const recent = await database.first<{ count: number }>(recentVerificationsStatement({ since }));
    return recent !== null && recent.count >= VERIFY_SOURCES_RATE_LIMIT;
  }

  async function verifyPage({ maxSources, boxSlug, sourceIds, cursor, dryRun, includeUnrecorded }: VerifyInput) {
    if (boxSlug !== undefined && (await findVisibleBox({ context, slug: boxSlug })) === null) {
      return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
    }
    const isRateLimited = dryRun !== true && (await isOverVerificationRate());
    if (isRateLimited) return errorResult({ message: VERIFICATION_RATE_LIMITED_MESSAGE });
    const sources = await database.all<UnverifiedSource>(
      unverifiedSourcesStatement({
        scope,
        boxSlug: boxSlug === undefined ? null : boxSlug,
        sourceIds: sourceIds === undefined ? [] : sourceIds,
        afterSourceId: cursor === undefined ? null : cursor,
        includeUnrecorded: includeUnrecorded === true,
        limit: maxSources,
      }),
    );
    const last = sources.at(-1);
    const nextCursor = sources.length === maxSources && last !== undefined ? last.sourceId : null;
    const estimatedUsd = verificationRequestCostUsd({ texts: sources.map((source) => source.text), language: context.jevLanguage });
    if (dryRun === true) {
      return simpleResult({ content: { dryRun: true, sources: sources.length, verified: 0, unavailable: 0, estimatedUsd, nextCursor } });
    }
    const verdicts = await sources.reduce<Promise<SourceVerdict[]>>(
      async (previous, source) => [...(await previous), await verifyStored({ source })],
      Promise.resolve([]),
    );
    const verified = verdicts.filter((verdict) => verdict.isVerified).length;
    const injectionSuspected = verdicts.filter((verdict) => verdict.isInjection).length;
    return simpleResult({
      content: {
        dryRun: false,
        sources: sources.length,
        verified,
        unavailable: sources.length - verified,
        injectionSuspected,
        estimatedUsd,
        nextCursor,
      },
    });
  }

  server.registerTool(
    Tool.VerifySources,
    {
      description:
        'Sends the stored text of sources whose verification was requested at intake and is not done yet to TypeSafe, in every box, restricted included, and records its divergences. Sources stored before requests were recorded have no record and are touched only with includeUnrecorded. At most maxSources per call, in id order; call again with the returned nextCursor until it is null. With dryRun it only counts and estimates the cost. Owner only.',
      inputSchema: verifyInputSchema,
      annotations: WRITE_ANNOTATIONS,
    },
    async (input) => {
      const { verificationFlight } = context;
      if (verificationFlight.isRunning) return errorResult({ message: VERIFICATION_RUNNING_MESSAGE });
      verificationFlight.isRunning = true;
      try {
        return await verifyPage(input);
      } finally {
        verificationFlight.isRunning = false;
      }
    },
  );
}
