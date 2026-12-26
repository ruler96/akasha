import {
  AuditedTable,
  boxSlugSchema,
  DATABASE_FALSE,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  MOVE_SOURCES_MAX_COUNT,
  MoveOutcome,
  SENSITIVITY_ORDER,
  Tool,
  type BoxRecord,
  type ChainSource,
  newEdgeReviewOf,
  boxScopeOf,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { BOX_NOT_FOUND_MESSAGE } from './boxes';
import { type RoleContext } from './types/context.types';
import { errorResult, simpleResult } from './envelope';
import { reapplyHeldJobs } from './media-extraction-runner';
import { identifierSchema } from './schemas';
import { instantOf } from './time';

type MoveResult = { requested: string; outcome: MoveOutcome; sourceId: string | null; reason: string | null };
type Located = { sourceId: string; boxId: number };
type Plan = { requested: string; chain: ChainSource[] };

const SELECTION_REQUIRED_MESSAGE = 'Pass sourceIds or externalReferences';
const ARCHIVED_TARGET_MESSAGE = 'Target box is archived';
const NOT_FOUND_MESSAGE = 'Source not found';
const REFERENCE_NOT_FOUND_MESSAGE = 'Source not found: if this content was imported under another reference, move it by source id';
const AMBIGUOUS_MESSAGE = 'The external reference matches sources in more than one box; move by source id';
const COLLISION_MESSAGE = 'The target box already holds the same content or the same external reference';
const SOURCE_MOVED_DETAIL = 'moved';
const LOWERED_PROTECTION_DETAIL = 'lowered protection';

const moveInputSchema = z
  .object({
    sourceIds: z.array(identifierSchema).min(1).max(MOVE_SOURCES_MAX_COUNT).optional(),
    externalReferences: z.array(z.string().min(1).max(EXTERNAL_REFERENCE_MAX_LENGTH)).min(1).max(MOVE_SOURCES_MAX_COUNT).optional(),
    toBox: boxSlugSchema,
  })
  .refine((input) => input.sourceIds !== undefined || input.externalReferences !== undefined, { message: SELECTION_REQUIRED_MESSAGE });

function result({ requested, outcome, sourceId, reason = null }: Omit<MoveResult, 'reason'> & { reason?: string | null }): MoveResult {
  return { requested, outcome, sourceId, reason };
}

function isLoweringProtection({ from, to }: { from: BoxRecord; to: BoxRecord }): boolean {
  const isLeavingRestriction = from.restricted !== DATABASE_FALSE && to.restricted === DATABASE_FALSE;
  const isLowerSensitivity = SENSITIVITY_ORDER.indexOf(to.sensitivity) < SENSITIVITY_ORDER.indexOf(from.sensitivity);
  return isLeavingRestriction || isLowerSensitivity;
}

type OwnerMoveToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clock'
  | 'digest'
  | 'database'
  | 'edgeJobs'
  | 'edgeJobIdentity'
  | 'intakeRepository'
  | 'mediaJobRepository'
  | 'mediaPreparationRepository'
  | 'ownerRelationshipReview'
  | 'scheduleSourceVectors'
  | 'scope'
  | 'sourceMoveRepository'
  | 'splitRepository'
  | 'unitOfWork'
  | 'verificationRepository'
>;

export function registerOwnerMoveTools({ server, context }: { server: ToolServer; context: OwnerMoveToolsContext }): void {
  const { database, scope, boxRepository } = context;
  const { role } = scope;

  async function locate({ requested, isReference }: { requested: string; isReference: boolean }): Promise<Located[]> {
    return context.sourceMoveRepository.movableSources({
      boxScope: boxScopeOf({ scope }),
      sourceId: isReference ? null : requested,
      externalReference: isReference ? requested : null,
    });
  }

  async function planOf({
    requested,
    isReference,
    target,
  }: {
    requested: string;
    isReference: boolean;
    target: BoxRecord;
  }): Promise<Plan | MoveResult> {
    const located = await locate({ requested, isReference });
    if (located.length === 0) {
      const reason = isReference ? REFERENCE_NOT_FOUND_MESSAGE : NOT_FOUND_MESSAGE;
      return result({ requested, outcome: MoveOutcome.Error, sourceId: null, reason });
    }
    if (located.length > 1) return result({ requested, outcome: MoveOutcome.Error, sourceId: null, reason: AMBIGUOUS_MESSAGE });
    const [only] = located;
    if (only === undefined) throw new Error('Located source vanished');
    if (only.boxId === target.id) return result({ requested, outcome: MoveOutcome.Unchanged, sourceId: only.sourceId });
    const chain = await context.sourceMoveRepository.sourceChain({ sourceIds: [only.sourceId] });
    const collisions = await Promise.all(
      chain.map((member) =>
        context.sourceMoveRepository.collidingSource({
          boxId: target.id,
          contentHash: member.contentHash,
          externalReference: member.externalReference,
        }),
      ),
    );
    if (collisions.some((collision) => collision !== null)) {
      return result({ requested, outcome: MoveOutcome.Error, sourceId: only.sourceId, reason: COLLISION_MESSAGE });
    }
    return { requested, chain };
  }

  server.registerTool(
    Tool.MoveSources,
    {
      description:
        'Moves sources, with their facts, relationships, commitments, evidence, excerpts, media links and verification, to another box in one transaction. Source ids and relationships are kept; an entity shared with a source that stays is copied into the target box, never moved. Superseded versions move with the current one. Moving out of a restricted box or to a lower sensitivity is audited. At most 50 sources per call. Owner only.',
      inputSchema: moveInputSchema,
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ sourceIds, externalReferences, toBox }) => {
      const boxes = await boxRepository.visibleBoxes({ boxScope: boxScopeOf({ scope }) });
      const target = boxes.find((box) => box.slug === toBox);
      if (target === undefined) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      if (target.archivedAt !== null) return errorResult({ message: ARCHIVED_TARGET_MESSAGE });
      const requests = [
        ...(sourceIds === undefined ? [] : sourceIds.map((requested) => ({ requested, isReference: false }))),
        ...(externalReferences === undefined ? [] : externalReferences.map((requested) => ({ requested, isReference: true }))),
      ];
      const planned = await Promise.all(requests.map((request) => planOf({ ...request, target })));
      const plans = planned.filter((entry): entry is Plan => 'chain' in entry);
      const skipped = planned.filter((entry): entry is MoveResult => !('chain' in entry));
      const chains = plans.flatMap((plan) => plan.chain);
      const uniqueChain = chains.filter((member, index) => chains.findIndex((other) => other.sourceId === member.sourceId) === index);
      const at = instantOf({ clock: context.clock });
      const audits = uniqueChain.map((member) => {
        const from = boxes.find((box) => box.id === member.boxId);
        if (from === undefined) throw new Error('Source box is not visible');
        const lowered = isLoweringProtection({ from, to: target }) ? `; ${LOWERED_PROTECTION_DETAIL}` : '';
        return {
          role,
          action: Tool.MoveSources,
          table: AuditedTable.Sources,
          target: member.sourceId,
          detail: `${SOURCE_MOVED_DETAIL} from ${from.slug} to ${target.slug}${lowered}`,
          domain: target.domain,
          sensitivity: target.sensitivity,
          boxId: target.id,
          at,
        };
      });
      if (uniqueChain.length > 0) {
        await context.sourceMoveRepository.moveSources({
          sources: uniqueChain.map((member) => ({ sourceId: member.sourceId, fromBoxId: member.boxId })),
          target: { boxId: target.id, domain: target.domain, sensitivity: target.sensitivity },
          audits,
          newEdgeReview: newEdgeReviewOf({ mode: await context.ownerRelationshipReview.current() }),
        });
        await reapplyHeldJobs({
          clock: context.clock,
          digest: context.digest,
          repositories: {
            auditLog: context.auditLog,
            edgeJobs: context.edgeJobs,
            edgeJobIdentity: context.edgeJobIdentity,
            intakeRepository: context.intakeRepository,
            mediaJobRepository: context.mediaJobRepository,
            mediaPreparationRepository: context.mediaPreparationRepository,
            splitRepository: context.splitRepository,
            unitOfWork: context.unitOfWork,
            verificationRepository: context.verificationRepository,
          },
          sourceIds: uniqueChain.map((member) => member.sourceId),
        });
        await context.scheduleSourceVectors();
      }
      const moved = plans.map((plan) => {
        const current = plan.chain.find((member) => member.supersededBy === null);
        return result({ requested: plan.requested, outcome: MoveOutcome.Moved, sourceId: current === undefined ? null : current.sourceId });
      });
      return simpleResult({ content: { toBox, results: [...skipped, ...moved] } });
    },
  );
}
