import {
  archiveBoxStatement,
  boxSlugSchema,
  auditStatement,
  AuditedTable,
  BOX_EXISTS_MESSAGE,
  createBoxStatement,
  Domain,
  renameBoxStatement,
  Sensitivity,
  setBoxRestrictionStatement,
  Tool,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { DESTRUCTIVE_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import { BOX_DESCRIPTION_MAX_LENGTH, BOX_NAME_MAX_LENGTH } from './constants';
import { BOX_NOT_FOUND_MESSAGE, findVisibleBox } from './boxes';
import { boxView } from './box-tools';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { instantOf } from './time';

const BOX_CREATED_DETAIL = 'box created';
const BOX_RENAMED_DETAIL = 'box renamed';
const BOX_RESTRICTED_DETAIL = 'box restricted';
const BOX_UNRESTRICTED_DETAIL = 'box unrestricted';
const BOX_ARCHIVED_DETAIL = 'box archived';

const boxNameSchema = z.string().min(1).max(BOX_NAME_MAX_LENGTH);

export function registerOwnerBoxTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope } = context;
  const { role } = scope;

  server.registerTool(
    Tool.CreateBox,
    {
      description:
        'Creates a box for one domain and sensitivity. A restricted box is invisible to every connection that does not name it. Owner only.',
      inputSchema: z.object({
        slug: boxSlugSchema,
        name: boxNameSchema,
        description: z.string().min(1).max(BOX_DESCRIPTION_MAX_LENGTH).optional(),
        domain: z.enum(Domain),
        sensitivity: z.enum(Sensitivity),
        restricted: z.boolean().default(false),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ slug, name, description, domain, sensitivity, restricted }) => {
      if ((await findVisibleBox({ context, slug })) !== null) return errorResult({ message: BOX_EXISTS_MESSAGE });
      const at = instantOf({ clock: context.clock });
      await database.run(
        createBoxStatement({
          slug,
          name,
          description: description === undefined ? null : description,
          domain,
          sensitivity,
          restricted,
          at,
        }),
      );
      const box = await findVisibleBox({ context, slug });
      if (box === null) throw new Error(`Box was not stored: ${slug}`);
      await database.run(
        auditStatement({
          role,
          action: Tool.CreateBox,
          table: AuditedTable.Boxes,
          target: slug,
          detail: BOX_CREATED_DETAIL,
          domain,
          sensitivity,
          boxId: box.id,
          at,
        }),
      );
      return simpleResult({ content: boxView({ box }) });
    },
  );

  server.registerTool(
    Tool.RenameBox,
    {
      description: 'Changes the display name of a box. The slug never changes. Owner only.',
      inputSchema: z.object({ slug: boxSlugSchema, name: boxNameSchema }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ slug, name }) => {
      const box = await findVisibleBox({ context, slug });
      if (box === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      await database.transaction([
        renameBoxStatement({ boxId: box.id, name }),
        auditStatement({
          role,
          action: Tool.RenameBox,
          table: AuditedTable.Boxes,
          target: slug,
          detail: BOX_RENAMED_DETAIL,
          domain: box.domain,
          sensitivity: box.sensitivity,
          boxId: box.id,
          at: instantOf({ clock: context.clock }),
        }),
      ]);
      return simpleResult({ content: { slug, name } });
    },
  );

  server.registerTool(
    Tool.SetBoxRestriction,
    {
      description:
        'Restricts a box so that only connections naming it and the owner can see it, or lifts the restriction. Takes effect on the next call of every connection. Owner only.',
      inputSchema: z.object({ slug: boxSlugSchema, restricted: z.boolean() }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ slug, restricted }) => {
      const box = await findVisibleBox({ context, slug });
      if (box === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      await database.transaction([
        setBoxRestrictionStatement({ boxId: box.id, restricted }),
        auditStatement({
          role,
          action: Tool.SetBoxRestriction,
          table: AuditedTable.Boxes,
          target: slug,
          detail: restricted ? BOX_RESTRICTED_DETAIL : BOX_UNRESTRICTED_DETAIL,
          domain: box.domain,
          sensitivity: box.sensitivity,
          boxId: box.id,
          at: instantOf({ clock: context.clock }),
        }),
      ]);
      return simpleResult({ content: { slug, restricted } });
    },
  );

  server.registerTool(
    Tool.ArchiveBox,
    {
      description: 'Archives a box: no new writes, and only the owner reads what it holds. Boxes are never deleted. Owner only.',
      inputSchema: z.object({ slug: boxSlugSchema }),
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ slug }) => {
      const box = await findVisibleBox({ context, slug });
      if (box === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      const at = instantOf({ clock: context.clock });
      await database.transaction([
        archiveBoxStatement({ boxId: box.id, at }),
        auditStatement({
          role,
          action: Tool.ArchiveBox,
          table: AuditedTable.Boxes,
          target: slug,
          detail: BOX_ARCHIVED_DETAIL,
          domain: box.domain,
          sensitivity: box.sensitivity,
          boxId: box.id,
          at,
        }),
      ]);
      return simpleResult({ content: { slug, archived: true } });
    },
  );
}
