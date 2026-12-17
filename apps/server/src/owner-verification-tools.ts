import {
  auditStatement,
  AuditedTable,
  boxSlugSchema,
  Tool,
  unverifiedSourcesStatement,
  verificationCostUsd,
  verifiedSourceStatements,
  verifierDivergences,
  verifyWithJev,
  VERIFY_SOURCES_MAX_COUNT,
  type UnverifiedSource,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { BOX_NOT_FOUND_MESSAGE, findVisibleBox } from './boxes';
import { ACCEPT_SOURCE_IDS_MAX_COUNT } from './constants';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { identifierSchema } from './schemas';
import { nowInstant } from './time';

type SourceVerdict = { isVerified: boolean; isInjection: boolean };

const SOURCE_VERIFIED_DETAIL = 'verified by Jev after storage';

export function registerOwnerVerificationTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope } = context;

  async function verifyStored({ source }: { source: UnverifiedSource }): Promise<SourceVerdict> {
    const decision = await verifyWithJev({ text: source.text, key: context.typesafeKey, language: context.jevLanguage });
    if (decision === null) return { isVerified: false, isInjection: false };
    const stored: string[] = JSON.parse(source.divergences);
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

  server.registerTool(
    Tool.VerifySources,
    {
      description:
        'Sends the text of stored sources that Jev has not verified yet to TypeSafe, in every box, restricted included, and records its divergences. At most maxSources per call, in id order; call again with the returned nextCursor until it is null. With dryRun it only counts and estimates the cost. Owner only.',
      inputSchema: z.object({
        maxSources: z.number().int().min(1).max(VERIFY_SOURCES_MAX_COUNT),
        boxSlug: boxSlugSchema.optional(),
        sourceIds: z.array(identifierSchema).min(1).max(ACCEPT_SOURCE_IDS_MAX_COUNT).optional(),
        cursor: identifierSchema.optional(),
        dryRun: z.boolean().optional(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ maxSources, boxSlug, sourceIds, cursor, dryRun }) => {
      if (boxSlug !== undefined && (await findVisibleBox({ context, slug: boxSlug })) === null) {
        return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      }
      const sources = await database.all<UnverifiedSource>(
        unverifiedSourcesStatement({
          scope,
          boxSlug: boxSlug === undefined ? null : boxSlug,
          sourceIds: sourceIds === undefined ? [] : sourceIds,
          afterSourceId: cursor === undefined ? null : cursor,
          limit: maxSources,
        }),
      );
      const last = sources.at(-1);
      const nextCursor = sources.length === maxSources && last !== undefined ? last.sourceId : null;
      const estimatedUsd = verificationCostUsd({ textLengths: sources.map((source) => source.text.length) });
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
    },
  );
}
