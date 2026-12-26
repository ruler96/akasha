import {
  allBoxesOptionOf,
  boxScopeOf,
  boxSlugSchema,
  ConnectionBoxMode,
  connectionBoxStateOf,
  generateApprovalId,
  instantAfter,
  instantOf,
  isDiscoverableBox,
  isSelectedOwner,
  selectionDecisionOf,
  SelectionOutcome,
  Tool,
  type BoxRecord,
  type ConnectionBoxSelection,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { boxView } from './box-tools';
import { BOX_NOT_FOUND_MESSAGE } from './boxes';
import { APPROVAL_TTL_SECONDS, CONNECTION_BOXES_MAX_COUNT, MILLISECONDS_PER_SECOND } from './constants';
import { type RoleContext } from './types/context.types';
import { errorResult, resultWithSource, simpleResult } from './envelope';
import { CONNECTION_SETUP_DESCRIPTION, SET_CONNECTION_BOXES_DESCRIPTION } from './prompts/connection-tool-descriptions.prompt';

const BOXES_WITH_ALL_MESSAGE = 'Mode all takes no boxes';
const BOXES_REQUIRED_MESSAGE = 'Mode selected needs at least one box';
const HOW_TO_CHANGE =
  'Call set_connection_boxes with mode all, or mode selected and the box slugs. A restricted box returns an approval link for the user to open.';
const APPROVAL_NOTE =
  'Nothing changed yet. Give this link to the user: the requested boxes are added only after they approve it with their passkey.';

function uniqueSlugsOf({ boxes }: { boxes: string[] | undefined }): string[] {
  if (boxes === undefined) return [];
  return [...new Set(boxes)];
}

function isBox(box: BoxRecord | null): box is BoxRecord {
  return box !== null;
}

type ConnectionToolsContext = Pick<RoleContext, 'auditLog' | 'boxRepository' | 'clientId' | 'clock' | 'connection' | 'random' | 'scope'>;

export function registerConnectionTools({ server, context }: { server: ToolServer; context: ConnectionToolsContext }): void {
  const { scope, connection, boxRepository, random, clock } = context;
  const { role } = scope;

  server.registerTool(
    Tool.ConnectionSetup,
    {
      description: CONNECTION_SETUP_DESCRIPTION,
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const selection = await connection.selection();
      const reachableBoxes = await boxRepository.visibleBoxes({ boxScope: boxScopeOf({ scope: { role, allowedBoxes: null } }) });
      const choices = isSelectedOwner({ role, selection })
        ? reachableBoxes.filter((box) => isDiscoverableBox({ box, selection }))
        : reachableBoxes;
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.ConnectionSetup,
        count: choices.length,
      });
      return resultWithSource({
        tool: Tool.ConnectionSetup,
        content: {
          state: connectionBoxStateOf({ selection }),
          boxes: choices.map((box) => boxView({ box })),
          selection,
          allBoxesOption: allBoxesOptionOf({ role }),
          how_to_change: HOW_TO_CHANGE,
        },
      });
    },
  );

  server.registerTool(
    Tool.SetConnectionBoxes,
    {
      description: SET_CONNECTION_BOXES_DESCRIPTION,
      inputSchema: z.object({
        mode: z.enum(ConnectionBoxMode),
        boxes: z.array(boxSlugSchema).max(CONNECTION_BOXES_MAX_COUNT).optional(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ mode, boxes }) => {
      const slugs = uniqueSlugsOf({ boxes });
      const isAllWithBoxes = mode === ConnectionBoxMode.All && slugs.length > 0;
      if (isAllWithBoxes) return errorResult({ message: BOXES_WITH_ALL_MESSAGE });
      const isSelectedWithoutBoxes = mode === ConnectionBoxMode.Selected && slugs.length === 0;
      if (isSelectedWithoutBoxes) return errorResult({ message: BOXES_REQUIRED_MESSAGE });
      const reachable = await Promise.all(
        slugs.map((slug) => boxRepository.visibleBoxBySlug({ boxScope: boxScopeOf({ scope: { role, allowedBoxes: [slug] } }), slug })),
      );
      const foundBoxes = reachable.filter(isBox);
      const selection: ConnectionBoxSelection = { mode, boxes: slugs };
      const decision = selectionDecisionOf({ role, stored: await connection.selection(), selection, foundBoxes });
      if (decision.outcome === SelectionOutcome.BoxNotFound) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      const at = instantOf({ clock });
      if (decision.outcome === SelectionOutcome.ApprovalRequired) {
        const expiresAt = instantAfter({ clock, milliseconds: APPROVAL_TTL_SECONDS * MILLISECONDS_PER_SECOND });
        const approvalUrl = await connection.requestApproval({ id: generateApprovalId({ random }), selection, at, expiresAt });
        return simpleResult({
          content: {
            state: decision.outcome,
            approval_url: approvalUrl,
            boxes_needing_approval: decision.boxesNeedingApproval,
            note: APPROVAL_NOTE,
          },
        });
      }
      await connection.save({ selection, at });
      return simpleResult({ content: { state: connectionBoxStateOf({ selection }), boxes: slugs } });
    },
  );
}
