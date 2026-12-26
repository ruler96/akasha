import {
  AuditedTable,
  boxSlugSchema,
  decisionOf,
  Divergence,
  Tool,
  verifierDivergences,
  verificationRateLimitMessage,
  VERIFY_SOURCES_MAX_COUNT,
  VERIFY_SOURCES_RATE_LIMIT,
  VERIFY_SOURCES_RATE_WINDOW_MS,
  type Clock,
  type UnverifiedSource,
  type VerificationRepository,
  boxScopeOf,
  unverifiedSourceEligibilityOf,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { BOX_NOT_FOUND_MESSAGE, findVisibleBox } from './boxes';
import {
  ACCEPT_SOURCE_IDS_MAX_COUNT,
  MILLISECONDS_PER_SECOND,
  VERIFICATION_BATCH_OVER_WINDOW_MESSAGE,
  VERIFICATION_RUNNING_MESSAGE,
} from './constants';
import { type RoleContext } from './types/context.types';
import { errorResult, simpleResult } from './envelope';
import { identifierSchema } from './schemas';
import { instantBefore, instantOf } from './time';
import type { SourceVerdict } from './types/owner-verification-tools.types';

const verifyInputSchema = z.object({
  maxSources: z.number().int().min(1).max(VERIFY_SOURCES_MAX_COUNT),
  boxSlug: boxSlugSchema.optional(),
  sourceIds: z.array(identifierSchema).min(1).max(ACCEPT_SOURCE_IDS_MAX_COUNT).optional(),
  cursor: identifierSchema.optional(),
  dryRun: z.boolean().optional(),
  includeUnrecorded: z.boolean().optional(),
});

type VerifyInput = z.infer<typeof verifyInputSchema>;

const SOURCE_VERIFIED_DETAIL = 'verified after storage';

export async function verificationRetryAfterSeconds({
  clock,
  verificationRepository,
  batchSize,
}: {
  clock: Clock;
  verificationRepository: VerificationRepository;
  batchSize: number;
}): Promise<number | null> {
  const since = instantBefore({ clock, milliseconds: VERIFY_SOURCES_RATE_WINDOW_MS });
  const recent = await verificationRepository.recentVerifications({ since, limit: VERIFY_SOURCES_RATE_LIMIT });
  const runsToRelease = recent.length + batchSize - VERIFY_SOURCES_RATE_LIMIT;
  if (runsToRelease <= 0) return null;
  const releasingRun = recent[runsToRelease - 1];
  if (releasingRun === undefined) throw new Error(VERIFICATION_BATCH_OVER_WINDOW_MESSAGE);
  const releaseInstant = Date.parse(releasingRun.happenedAt) + VERIFY_SOURCES_RATE_WINDOW_MS;
  return Math.max(1, Math.ceil((releaseInstant - clock.now()) / MILLISECONDS_PER_SECOND));
}

type OwnerVerificationToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clock'
  | 'ownerLanguage'
  | 'sourceVerifier'
  | 'scope'
  | 'unitOfWork'
  | 'verificationFlight'
  | 'verificationRepository'
>;

export function registerOwnerVerificationTools({ server, context }: { server: ToolServer; context: OwnerVerificationToolsContext }): void {
  const { auditLog, scope, unitOfWork } = context;

  async function verifyStored({ source }: { source: UnverifiedSource }): Promise<SourceVerdict> {
    const decision = decisionOf({
      verdict: await context.sourceVerifier.verify({ text: source.text, language: context.ownerLanguage.verification }),
    });
    if (decision === null) return { isVerified: false, isInjection: false };
    const stored = (JSON.parse(source.divergences) as string[]).filter((flag) => flag !== Divergence.VerifierUnavailable);
    const flags = verifierDivergences({ decision, domain: source.domain, sensitivity: source.sensitivity });
    const at = instantOf({ clock: context.clock });
    await unitOfWork.commit({
      operations: [
        context.verificationRepository.verifyOperation({
          sourceId: source.sourceId,
          divergences: [...stored, ...flags.filter((flag) => !stored.includes(flag))],
          injectionSuspected: source.injectionSuspected === 1 || decision.injection,
          at,
        }),
        auditLog.auditOperation({
          entry: {
            role: scope.role,
            action: Tool.VerifySources,
            table: AuditedTable.Sources,
            target: source.sourceId,
            detail: SOURCE_VERIFIED_DETAIL,
            domain: source.domain,
            sensitivity: source.sensitivity,
            boxId: source.boxId,
            at,
          },
        }),
      ],
    });
    return { isVerified: true, isInjection: decision.injection };
  }

  async function verifyPage({ maxSources, boxSlug, sourceIds, cursor, dryRun, includeUnrecorded }: VerifyInput) {
    if (
      boxSlug !== undefined &&
      (await findVisibleBox({ boxRepository: context.boxRepository, scope: context.scope, slug: boxSlug })) === null
    ) {
      return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
    }
    const retryAfterSeconds =
      dryRun === true
        ? null
        : await verificationRetryAfterSeconds({
            clock: context.clock,
            verificationRepository: context.verificationRepository,
            batchSize: maxSources,
          });
    if (retryAfterSeconds !== null) return errorResult({ message: verificationRateLimitMessage({ retryAfterSeconds }) });
    const sources = await context.verificationRepository.unverifiedSources({
      boxScope: boxScopeOf({ scope }),
      boxSlug: boxSlug === undefined ? null : boxSlug,
      sourceIds: sourceIds === undefined ? [] : sourceIds,
      afterSourceId: cursor === undefined ? null : cursor,
      includeUnrecorded: includeUnrecorded === true,
      sourceEligibility: unverifiedSourceEligibilityOf(),
      limit: maxSources,
    });
    const last = sources.at(-1);
    const nextCursor = sources.length === maxSources && last !== undefined ? last.sourceId : null;
    const estimatedUsd = context.sourceVerifier.estimateCostUsd({
      texts: sources.map((source) => source.text),
      language: context.ownerLanguage.verification,
    });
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
        'Sends the stored text of sources whose verification was requested at intake and is not done yet to the verifier, in every box, restricted included, and records its divergences. Sources stored before requests were recorded have no record and are touched only with includeUnrecorded. At most maxSources per call, in id order; call again with the returned nextCursor until it is null. With dryRun it only counts and estimates the cost. Owner only.',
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
