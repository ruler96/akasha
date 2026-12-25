import {
  AgentRole,
  Domain,
  MEDIA_SHA256_LENGTH,
  MediaType,
  MILLISECONDS_PER_DAY,
  NOT_IMPORTED_LIFETIME_DAYS,
  NOT_IMPORTED_LIST_LIMIT,
  NotImportedReason,
  Sensitivity,
  Tool,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callTool, listTools, obtainToken, toolContent, toolError } from './client';
import { callToolWithGrant } from './grant-client';
import { withBrain } from './adapters/brain';
import { createOwner, primaryOwner, type TestOwner } from './owners';
import { mediaKeyOf } from '../src/media-key';
import { testEnvironment } from './adapters/test-worker';

const HOME_BOX = 'home-personal';
const SECRET_BOX = {
  slug: 'work-secret-not-imported',
  name: 'Work secret not imported',
  domain: Domain.Work,
  sensitivity: Sensitivity.Secret,
  restricted: true,
};
const SHA256 = 'a'.repeat(64);
const UNSUPPORTED_REASON = NotImportedReason.NotSupportedYet;
const UNSUPPORTED_DETAIL = 'image/heic';
const BRIEF_LINE = `pasta: 1 arquivo não importado em home-personal: ${UNSUPPORTED_REASON}`;

function recordItem({ box = HOME_BOX, sha256 = SHA256 }: { box?: string; sha256?: string } = {}) {
  return { box, name: 'foto.heic', mime: 'image/heic', size: 2048, sha256, reason: UNSUPPORTED_REASON, detail: UNSUPPORTED_DETAIL };
}

async function ownerTokenOf({ owner }: { owner: TestOwner }): Promise<string> {
  return (await obtainToken({ owner, role: AgentRole.Owner })).access_token;
}

async function recordNotImported({ token, items }: { token: string; items: Record<string, unknown>[] }) {
  return callTool({ token, name: Tool.RecordNotImported, args: { items } });
}

async function briefOf({ token }: { token: string }): Promise<{ notImported: number; notImportedLine: string | null }> {
  const brief = toolContent(await callTool({ token, name: Tool.Brief, args: {} })) as {
    notImported: number;
    notImportedLine: string | null;
  };
  return { notImported: brief.notImported, notImportedLine: brief.notImportedLine };
}

async function importWithMedia({ token, sha256 }: { token: string; sha256: string }): Promise<void> {
  const response = await callTool({
    token,
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference: 'imported-later',
          originalDate: '2026-12-20',
          box: HOME_BOX,
          sourceType: MediaType.Note,
          title: 'Foto importada depois',
          text: 'Foto que chegou pela pasta',
          model: 'not-imported-test',
          media: [sha256],
        },
      ],
    },
  });
  expect(toolError(response)).toBeNull();
}

describe('files the automatic folder could not import', () => {
  it('extraction_status lists them and brief counts them with a ready line', async () => {
    const token = await ownerTokenOf({ owner: primaryOwner() });
    const recorded = await recordNotImported({ token, items: [recordItem()] });
    expect(toolContent(recorded)).toEqual({ recorded: 1 });
    const status = toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: { offset: 0 } })) as {
      notImported: { box: string; name: string; reason: string; detail: string | null; sha256: string }[];
      notImportedTotal: number;
    };
    expect(status.notImportedTotal).toBe(1);
    expect(status.notImported).toEqual([
      expect.objectContaining({ box: HOME_BOX, name: 'foto.heic', reason: UNSUPPORTED_REASON, detail: UNSUPPORTED_DETAIL, sha256: SHA256 }),
    ]);
    expect(await briefOf({ token })).toEqual({ notImported: 1, notImportedLine: BRIEF_LINE });
  });

  it('an entry disappears when a source imports the same sha256', async () => {
    const owner = primaryOwner();
    const token = await ownerTokenOf({ owner });
    await recordNotImported({ token, items: [recordItem()] });
    await testEnvironment.MEDIA.put(mediaKeyOf({ ownerId: owner.ownerId, sha256: SHA256 }), new Uint8Array([1, 2, 3]), {
      httpMetadata: { contentType: 'image/heic' },
    });
    await testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(owner.ownerId)).registerMedia({
      sha256: SHA256,
      mime: 'image/heic',
      size: 3,
    });
    await importWithMedia({ token, sha256: SHA256 });
    expect(await briefOf({ token })).toEqual({ notImported: 0, notImportedLine: null });
  });

  it('an entry disappears 30 days after it was recorded', async () => {
    const owner = primaryOwner();
    const token = await ownerTokenOf({ owner });
    await recordNotImported({ token, items: [recordItem()] });
    const lapsed = new Date(Date.now() - (NOT_IMPORTED_LIFETIME_DAYS * MILLISECONDS_PER_DAY + 1)).toISOString();
    await withBrain({
      owner,
      work: (database) => database.run({ sql: 'UPDATE not_imported SET recorded_at = ? WHERE sha256 = ?', params: [lapsed, SHA256] }),
    });
    expect(await briefOf({ token })).toEqual({ notImported: 0, notImportedLine: null });
  });

  it('an expired entry is deleted from the table when a new one is recorded', async () => {
    const owner = primaryOwner();
    const token = await ownerTokenOf({ owner });
    await recordNotImported({ token, items: [recordItem()] });
    const lapsed = new Date(Date.now() - (NOT_IMPORTED_LIFETIME_DAYS * MILLISECONDS_PER_DAY + 1)).toISOString();
    await withBrain({
      owner,
      work: (database) => database.run({ sql: 'UPDATE not_imported SET recorded_at = ? WHERE sha256 = ?', params: [lapsed, SHA256] }),
    });
    await recordNotImported({ token, items: [recordItem({ sha256: 'c'.repeat(MEDIA_SHA256_LENGTH) })] });
    const remaining = await withBrain({
      owner,
      work: (database) =>
        database.first<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM not_imported WHERE sha256 = ?', params: [SHA256] }),
    });
    expect(remaining).toEqual({ count: 0 });
  });

  it('extraction_status pages the list with notImportedOffset', async () => {
    const token = await ownerTokenOf({ owner: primaryOwner() });
    const items = Array.from({ length: NOT_IMPORTED_LIST_LIMIT + 1 }, (_, index) =>
      recordItem({ sha256: index.toString(16).padStart(MEDIA_SHA256_LENGTH, '0') }),
    );
    await recordNotImported({ token, items });
    const firstPage = toolContent(await callTool({ token, name: Tool.ExtractionStatus, args: { notImportedOffset: 0 } })) as {
      notImported: unknown[];
      notImportedTotal: number;
    };
    const secondPage = toolContent(
      await callTool({ token, name: Tool.ExtractionStatus, args: { notImportedOffset: NOT_IMPORTED_LIST_LIMIT } }),
    ) as { notImported: unknown[]; notImportedTotal: number };
    expect(firstPage.notImported).toHaveLength(NOT_IMPORTED_LIST_LIMIT);
    expect(secondPage.notImported).toHaveLength(1);
    expect(firstPage.notImportedTotal).toBe(NOT_IMPORTED_LIST_LIMIT + 1);
  });

  it('another owner does not see them', async () => {
    const token = await ownerTokenOf({ owner: primaryOwner() });
    await recordNotImported({ token, items: [recordItem()] });
    const other = await createOwner();
    const otherToken = await ownerTokenOf({ owner: other });
    expect(await briefOf({ token: otherToken })).toEqual({ notImported: 0, notImportedLine: null });
  });

  it('a box the connection cannot see hides its entries', async () => {
    const owner = primaryOwner();
    const token = await ownerTokenOf({ owner });
    await callTool({ token, name: Tool.CreateBox, args: SECRET_BOX });
    await recordNotImported({ token, items: [recordItem({ box: SECRET_BOX.slug, sha256: 'b'.repeat(64) })] });
    expect(await briefOf({ token })).toEqual({ notImported: 1, notImportedLine: expect.stringContaining(SECRET_BOX.slug) });
    const mentorBrief = toolContent(
      await callToolWithGrant({ owner, role: AgentRole.Mentor, allowedBoxes: [HOME_BOX], name: Tool.Brief, args: {} }),
    ) as { notImported: number };
    expect(mentorBrief.notImported).toBe(0);
  });

  it('a reason outside the fixed set is refused', async () => {
    const token = await ownerTokenOf({ owner: primaryOwner() });
    const response = await recordNotImported({
      token,
      items: [{ ...recordItem({ sha256: 'd'.repeat(MEDIA_SHA256_LENGTH) }), reason: 'banana' }],
    });
    expect(JSON.stringify(response)).toContain('reason');
    expect(await briefOf({ token })).toEqual({ notImported: 0, notImportedLine: null });
  });

  it('only the owner is offered the recording tool', async () => {
    const mentor = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    const offered = (await listTools({ token: mentor })).map((tool) => tool.name);
    expect(offered).not.toContain(Tool.RecordNotImported);
    expect(JSON.stringify(await recordNotImported({ token: mentor, items: [recordItem()] }))).toContain('not found');
  });
});
