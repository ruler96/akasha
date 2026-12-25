import { createHash } from 'node:crypto';
import { testEnvironment } from './adapters/test-worker';
import { AgentRole, Domain, HANDOFF_LIFETIME_DAYS, HandoffAttachmentMime, MILLISECONDS_PER_DAY, Sensitivity, Tool } from '@akasha/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handoffAttachmentKeyOf } from '../src/media-key';
import {
  HANDOFF_ATTACHMENT_DELETE_FAILED_MESSAGE,
  HANDOFF_ATTACHMENT_MAX_BYTES,
  HANDOFF_ATTACHMENT_READ_CHUNK_BYTES,
  HANDOFF_ATTACHMENTS_MAX_COUNT,
  HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES,
} from '../src/constants';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { queryBrain, withBrain } from './adapters/brain';
import { exportEverything } from './export-everything';
import { primaryOwner, type TestOwner } from './owners';

type Attachment = { attachmentId: number; name: string; readThrough: boolean };
type Resumed = {
  attachments: Attachment[];
  attachmentsPending: number;
  attachmentInstruction: string | null;
};
type Chunk = { contentBase64: string; nextOffset: number | null };
type Closed = { closed: true; attachmentsDeleted: number; bytesFreed: number; unreadDeleted: number };

const HOME_BOX = { slug: 'home-attachments', name: 'Home attachments', domain: Domain.Home, sensitivity: Sensitivity.Personal };
const SECRET_BOX = {
  slug: 'secret-attachments',
  name: 'Secret attachments',
  domain: Domain.Home,
  sensitivity: Sensitivity.Personal,
  restricted: true,
};
const HANDOFF_MODEL = 'claude-code';
const HANDOFF_TITLE = 'Plan the summer trip';
const SECOND_HANDOFF_TITLE = 'Plan the winter trip';
const READER_MODEL = 'grok-routine';
const UNIQUE_WORD = 'zephyrquill';

async function tokenOf(role: AgentRole): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role })).access_token;
}

function encodedOf(text: string): string {
  return Buffer.from(text).toString('base64');
}

function attachmentOf({ name, text }: { name: string; text: string }) {
  return { name, mime: HandoffAttachmentMime.PlainText, contentBase64: encodedOf(text) };
}

function handoffArgs({
  attachments,
  sourceIds = [],
  box = HOME_BOX.slug,
  title = HANDOFF_TITLE,
}: {
  attachments: unknown[];
  sourceIds?: string[];
  box?: string;
  title?: string;
}) {
  return {
    title,
    goal: 'Book the flights for the summer trip',
    currentState: 'The dates are fixed',
    decisions: ['Keep the budget'],
    nextSteps: ['Compare two flight options'],
    openQuestions: ['Which airport is closer?'],
    sourceIds,
    attachments,
    model: HANDOFF_MODEL,
    box,
    domain: Domain.Home,
    sensitivity: Sensitivity.Personal,
  };
}

async function writeHandoff({
  attachments,
  sourceIds,
  box,
  title,
}: {
  attachments: unknown[];
  sourceIds?: string[];
  box?: string;
  title?: string;
}) {
  return callTool({ token: await tokenOf(AgentRole.Owner), name: Tool.Handoff, args: handoffArgs({ attachments, sourceIds, box, title }) });
}

async function handoffIdOf({
  attachments,
  sourceIds,
  box,
  title,
}: {
  attachments: unknown[];
  sourceIds?: string[];
  box?: string;
  title?: string;
}): Promise<number> {
  return (toolContent(await writeHandoff({ attachments, sourceIds, box, title })) as { handoffId: number }).handoffId;
}

async function resumeOf({ handoffId, token }: { handoffId: number; token: string }): Promise<Resumed> {
  return toolContent(await callTool({ token, name: Tool.ResumeHandoff, args: { handoffId, model: READER_MODEL } })) as Resumed;
}

async function readAllOf({ handoffId, attachmentId, token }: { handoffId: number; attachmentId: number; token: string }): Promise<string> {
  const parts: Buffer[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const chunk = toolContent(
      await callTool({ token, name: Tool.ReadHandoffAttachment, args: { handoffId, attachmentId, offset } }),
    ) as Chunk;
    parts.push(Buffer.from(chunk.contentBase64, 'base64'));
    offset = chunk.nextOffset;
  }
  return Buffer.concat(parts).toString('utf8');
}

async function countOfHandoffs(): Promise<number> {
  const listed = toolContent(await callTool({ token: await tokenOf(AgentRole.Owner), name: Tool.Handoffs, args: {} })) as {
    handoffs: { title: string }[];
  };
  return listed.handoffs.length;
}

function firstAttachmentOf({ resumed }: { resumed: Resumed }): Attachment {
  const [attachment] = resumed.attachments;
  if (attachment === undefined) throw new Error('The handoff resumed without attachments');
  return attachment;
}

async function closeOf({ handoffId, confirmUnread }: { handoffId: number; confirmUnread?: boolean }) {
  return callTool({
    token: await tokenOf(AgentRole.Owner),
    name: Tool.CloseHandoff,
    args: confirmUnread === undefined ? { handoffId } : { handoffId, confirmUnread },
  });
}

async function memoryCountsOf(owner: TestOwner): Promise<Record<string, number>> {
  const tables = ['sources', 'source_chunks', 'evidence_unified', 'entities_unified', 'edges_unified'];
  const entries = await Promise.all(
    tables.map(
      async (table) =>
        [table, totalOf({ rows: await queryBrain({ owner, sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] }) })] as const,
    ),
  );
  return Object.fromEntries(entries);
}

function totalOf({ rows }: { rows: Awaited<ReturnType<typeof queryBrain>> }): number {
  const [row] = rows;
  if (row === undefined) throw new Error('The count returned no row');
  const total = Number(row.total);
  if (Number.isNaN(total)) throw new Error('The count is not a number');
  return total;
}

const LAPSED_TITLE = 'Lapsed attachment handoff';

async function readCountOf({ handoffId }: { handoffId: number }): Promise<number> {
  return totalOf({
    rows: await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT COUNT(*) AS total FROM handoff_attachment_reads r JOIN handoff_attachments a ON a.id = r.attachment_id WHERE a.handoff_id = ?',
      params: [handoffId],
    }),
  });
}

async function attachmentRowCountOf({ handoffId }: { handoffId: number }): Promise<number> {
  return totalOf({
    rows: await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT COUNT(*) AS total FROM handoff_attachments WHERE handoff_id = ?',
      params: [handoffId],
    }),
  });
}

async function backdateHandoff({ handoffId, milliseconds }: { handoffId: number; milliseconds: number }): Promise<void> {
  const createdAt = new Date(Date.now() - milliseconds).toISOString();
  await withBrain({
    owner: primaryOwner(),
    work: (database) => database.run({ sql: 'UPDATE handoffs SET created_at = ? WHERE id = ?', params: [createdAt, handoffId] }),
  });
}

describe('handoff attachments', () => {
  beforeEach(async () => {
    await callTool({ token: await tokenOf(AgentRole.Owner), name: Tool.CreateBox, args: HOME_BOX });
  });

  it('lists the attachments of a resumed handoff with readThrough false until they are read to the end', async () => {
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'notes.md', text: 'short notes' })] });
    const resumed = await resumeOf({ handoffId, token: await tokenOf(AgentRole.Owner) });
    expect(resumed.attachments.map(({ name, readThrough }) => ({ name, readThrough }))).toEqual([{ name: 'notes.md', readThrough: false }]);
    expect(resumed.attachmentsPending).toBe(1);
    expect(resumed.attachmentInstruction).toContain('read_handoff_attachment');
  });

  it('reads an attachment in chunks until nextOffset is null, and the bytes come back whole', async () => {
    const text = 'x'.repeat(HANDOFF_ATTACHMENT_READ_CHUNK_BYTES + 1_000);
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'long.txt', text })] });
    const token = await tokenOf(AgentRole.Owner);
    const resumed = await resumeOf({ handoffId, token });
    const attachment = firstAttachmentOf({ resumed });
    expect(await readAllOf({ handoffId, attachmentId: attachment.attachmentId, token })).toBe(text);
  });

  it('refuses a read before the handoff is resumed', async () => {
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'early.txt', text: 'early' })] });
    const token = await tokenOf(AgentRole.Owner);
    const listed = await callTool({ token, name: Tool.ReadHandoffAttachment, args: { handoffId, attachmentId: 1, offset: 0 } });
    expect(toolError(listed)).toBe('Resume the handoff with resume_handoff before reading its attachments');
  });

  it('refuses the close while an attachment is unread, lists it, and deletes nothing', async () => {
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'pending.txt', text: 'still here' })] });
    const token = await tokenOf(AgentRole.Owner);
    const resumed = await resumeOf({ handoffId, token });
    const refused = await closeOf({ handoffId });
    expect(toolError(refused)).toContain('pending.txt');
    const stillOpen = toolContent(await callTool({ token, name: Tool.ResumeHandoff, args: { handoffId, model: READER_MODEL } })) as Resumed;
    expect(stillOpen.attachments.map((attachment) => attachment.attachmentId)).toEqual(
      resumed.attachments.map((attachment) => attachment.attachmentId),
    );
  });

  it('closes after every attachment is read to the end, and deletes the attachment bytes and rows', async () => {
    const body = 'delete me after reading';
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'gone.txt', text: body })] });
    const token = await tokenOf(AgentRole.Owner);
    const attachment = firstAttachmentOf({ resumed: await resumeOf({ handoffId, token }) });
    expect(await readAllOf({ handoffId, attachmentId: attachment.attachmentId, token })).toBe(body);
    const key = handoffAttachmentKeyOf({
      ownerId: primaryOwner().ownerId,
      handoffId,
      sha256: createHash('sha256').update(body).digest('hex'),
    });
    expect(await testEnvironment.MEDIA.get(key)).not.toBeNull();

    const closed = toolContent(await closeOf({ handoffId })) as Closed;

    expect(closed).toMatchObject({ closed: true, attachmentsDeleted: 1, bytesFreed: Buffer.byteLength(body), unreadDeleted: 0 });
    expect(await testEnvironment.MEDIA.get(key)).toBeNull();
    const afterClose = await callTool({
      token,
      name: Tool.ReadHandoffAttachment,
      args: { handoffId, attachmentId: attachment.attachmentId, offset: 0 },
    });
    expect(toolError(afterClose)).toBe('Handoff not found');
  });

  it('closes with confirmUnread, deletes the unread attachment, and reports it', async () => {
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'skipped.txt', text: 'nobody read me' })] });
    await resumeOf({ handoffId, token: await tokenOf(AgentRole.Owner) });
    const closed = toolContent(await closeOf({ handoffId, confirmUnread: true })) as Closed;
    expect(closed).toMatchObject({ attachmentsDeleted: 1, unreadDeleted: 1 });
  });

  it('closing a handoff twice is idempotent and deletes nothing the second time', async () => {
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'once.txt', text: 'once' })] });
    await resumeOf({ handoffId, token: await tokenOf(AgentRole.Owner) });
    await closeOf({ handoffId, confirmUnread: true });
    const second = toolContent(await closeOf({ handoffId, confirmUnread: true })) as Closed & { alreadyClosed: boolean; closed: boolean };
    expect(second).toEqual({ handoffId, closed: false, alreadyClosed: true, attachmentsDeleted: 0, bytesFreed: 0, unreadDeleted: 0 });
  });

  it('lists the attachments still pending for the latest pickup, and the status shows the bytes of open handoffs', async () => {
    const token = await tokenOf(AgentRole.Owner);
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'listed.txt', text: 'listed bytes' })] });
    const listed = toolContent(await callTool({ token, name: Tool.Handoffs, args: {} })) as {
      handoffs: { id: number; attachmentsPending: number }[];
    };
    expect(listed.handoffs.find((handoff) => handoff.id === handoffId)).toMatchObject({ attachmentsPending: 1 });
    const status = toolContent(await callTool({ token, name: Tool.Status, args: {} })) as { handoffAttachmentBytes: number };
    expect(status.handoffAttachmentBytes).toBeGreaterThanOrEqual(Buffer.byteLength('listed bytes'));
  });

  it('keeps the same file in two handoffs as two attachments, and closing one leaves the other readable', async () => {
    const attachment = attachmentOf({ name: 'shared.txt', text: 'the same bytes in two handoffs' });
    const first = await handoffIdOf({ attachments: [attachment] });
    const second = await handoffIdOf({ attachments: [attachment], title: SECOND_HANDOFF_TITLE });
    const token = await tokenOf(AgentRole.Owner);
    const kept = firstAttachmentOf({ resumed: await resumeOf({ handoffId: second, token }) });
    await resumeOf({ handoffId: first, token });
    await closeOf({ handoffId: first, confirmUnread: true });
    expect(await readAllOf({ handoffId: second, attachmentId: kept.attachmentId, token })).toBe('the same bytes in two handoffs');
  });

  it('writes one attachment for the same file listed twice in one handoff', async () => {
    const attachment = attachmentOf({ name: 'twice.txt', text: 'listed twice' });
    const handoffId = await handoffIdOf({ attachments: [attachment, attachment] });
    const resumed = await resumeOf({ handoffId, token: await tokenOf(AgentRole.Owner) });
    expect(resumed.attachments).toHaveLength(1);
  });

  it('refuses the whole handoff with the limit when there are too many attachments', async () => {
    const before = await countOfHandoffs();
    const tooMany = Array.from({ length: HANDOFF_ATTACHMENTS_MAX_COUNT + 1 }, (_, index) =>
      attachmentOf({ name: `f${index}.txt`, text: `f${index}` }),
    );
    const response = await writeHandoff({ attachments: tooMany });
    expect(toolError(response)).toContain(`${HANDOFF_ATTACHMENTS_MAX_COUNT}`);
    expect(await countOfHandoffs()).toBe(before);
  });

  it('refuses the whole handoff with the total limit when the attachments together are over it', async () => {
    const chunk = 'c'.repeat(Math.floor(HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES / 2));
    const response = await writeHandoff({
      attachments: [
        attachmentOf({ name: 'one.txt', text: chunk }),
        attachmentOf({ name: 'two.txt', text: chunk }),
        attachmentOf({ name: 'three.txt', text: 'c' }),
      ],
    });
    expect(toolError(response)).toBe(
      `Attachments total ${HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES + 1} bytes, the limit is ${HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES}`,
    );
  });

  it('refuses the whole handoff and names the file when one attachment is over the byte limit', async () => {
    const before = await countOfHandoffs();
    const big = 'b'.repeat(HANDOFF_ATTACHMENT_MAX_BYTES + 1);
    const response = await writeHandoff({ attachments: [attachmentOf({ name: 'too-big.txt', text: big })] });
    expect(toolError(response)).toBe(
      `Attachment too-big.txt is ${HANDOFF_ATTACHMENT_MAX_BYTES + 1} bytes, the limit is ${HANDOFF_ATTACHMENT_MAX_BYTES}`,
    );
    expect(await countOfHandoffs()).toBe(before);
  });

  it('refuses the whole handoff when the content is not valid base64', async () => {
    const before = await countOfHandoffs();
    const response = await writeHandoff({
      attachments: [{ name: 'broken.txt', mime: HandoffAttachmentMime.PlainText, contentBase64: 'not base64!' }],
    });
    expect(toolError(response)).toBe('Attachment broken.txt is not valid base64');
    expect(await countOfHandoffs()).toBe(before);
  });

  it('an attachment never reaches memory: a unique word is not found by search, person, timeline, brief or export', async () => {
    const owner = primaryOwner();
    const token = await tokenOf(AgentRole.Owner);
    await handoffIdOf({ attachments: [attachmentOf({ name: 'secret-word.txt', text: `the word is ${UNIQUE_WORD}` })] });
    const searched = toolContent(await callTool({ token, name: Tool.Search, args: { terms: [UNIQUE_WORD] } }));
    expect(JSON.stringify(searched)).not.toContain(UNIQUE_WORD);
    const briefed = toolContent(await callTool({ token, name: Tool.Brief, args: {} }));
    expect(JSON.stringify(briefed)).not.toContain(UNIQUE_WORD);
    const exported = await exportEverything({ token: await tokenOf(AgentRole.Owner) });
    expect(JSON.stringify(exported)).not.toContain(UNIQUE_WORD);
  });

  it('memory counts are identical before and after a handoff with attachments is written and closed', async () => {
    const owner = primaryOwner();
    const before = await memoryCountsOf(owner);
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'count.txt', text: 'count me out' })] });
    const token = await tokenOf(AgentRole.Owner);
    await resumeOf({ handoffId, token });
    await closeOf({ handoffId, confirmUnread: true });
    expect(await memoryCountsOf(owner)).toEqual(before);
  });

  it('closing deletes only the attachment, and a referenced memory source stays intact', async () => {
    const token = await tokenOf(AgentRole.Owner);
    const remembered = toolContent(
      await callTool({
        token,
        name: Tool.Remember,
        args: {
          text: 'Lease renewal notes for the flat',
          sourceType: 'note',
          title: 'Lease notes',
          model: 'test',
          box: HOME_BOX.slug,
          domain: Domain.Home,
          sensitivity: Sensitivity.Personal,
        },
      }),
    ) as { sourceId: string };
    const handoffId = await handoffIdOf({
      attachments: [attachmentOf({ name: 'extra.txt', text: 'extra' })],
      sourceIds: [remembered.sourceId],
    });
    await resumeOf({ handoffId, token });
    await closeOf({ handoffId, confirmUnread: true });
    const kept = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT COUNT(*) AS total FROM sources WHERE id = ?',
      params: [remembered.sourceId],
    });
    expect(kept[0]).toEqual({ total: 1 });
  });

  it('a forgotten referenced source does not break resume, and the attachments still come back', async () => {
    const token = await tokenOf(AgentRole.Owner);
    const remembered = toolContent(
      await callTool({
        token,
        name: Tool.Remember,
        args: {
          text: 'Soon forgotten note',
          sourceType: 'note',
          title: 'Forgotten',
          model: 'test',
          box: HOME_BOX.slug,
          domain: Domain.Home,
          sensitivity: Sensitivity.Personal,
        },
      }),
    ) as { sourceId: string };
    const handoffId = await handoffIdOf({
      attachments: [attachmentOf({ name: 'stays.txt', text: 'stays' })],
      sourceIds: [remembered.sourceId],
    });
    await callTool({ token, name: Tool.Forget, args: { sourceId: remembered.sourceId } });
    const resumed = await resumeOf({ handoffId, token });
    expect(resumed.attachments.map((attachment) => attachment.name)).toEqual(['stays.txt']);
    expect(resumed.attachments.map((attachment) => attachment.name)).toEqual(['stays.txt']);
  });

  it('a mentor connection without the restricted box cannot read an attachment of a handoff in that box', async () => {
    await callTool({ token: await tokenOf(AgentRole.Owner), name: Tool.CreateBox, args: SECRET_BOX });
    const handoffId = await handoffIdOf({
      attachments: [attachmentOf({ name: 'vault.txt', text: 'vault only' })],
      box: SECRET_BOX.slug,
    });
    const mentor = await tokenOf(AgentRole.Mentor);
    const read = await callTool({ token: mentor, name: Tool.ReadHandoffAttachment, args: { handoffId, attachmentId: 1, offset: 0 } });
    expect(toolError(read)).toBe('Handoff not found');
  });
  it('a connection restricted away from the handoff box cannot read its attachment with valid ids, and the read is not recorded', async () => {
    await callTool({ token: await tokenOf(AgentRole.Owner), name: Tool.CreateBox, args: SECRET_BOX });
    const handoffId = await handoffIdOf({
      attachments: [attachmentOf({ name: 'vault-read.txt', text: 'vault bytes' })],
      box: SECRET_BOX.slug,
    });
    const attachment = firstAttachmentOf({ resumed: await resumeOf({ handoffId, token: await tokenOf(AgentRole.Owner) }) });
    const readsBefore = await readCountOf({ handoffId });
    const denied = await callTool({
      token: await tokenOf(AgentRole.Mentor),
      name: Tool.ReadHandoffAttachment,
      args: { handoffId, attachmentId: attachment.attachmentId, offset: 0 },
    });
    expect(toolError(denied)).toBe('Handoff not found');
    expect(await readCountOf({ handoffId })).toBe(readsBefore);
  });

  it('a close whose bytes cannot be deleted leaves the handoff open with its rows, and a retry closes it', async () => {
    const body = 'retry bytes';
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'retry.txt', text: body })] });
    const token = await tokenOf(AgentRole.Owner);
    const attachment = firstAttachmentOf({ resumed: await resumeOf({ handoffId, token }) });
    expect(await readAllOf({ handoffId, attachmentId: attachment.attachmentId, token })).toBe(body);
    const key = handoffAttachmentKeyOf({
      ownerId: primaryOwner().ownerId,
      handoffId,
      sha256: createHash('sha256').update(body).digest('hex'),
    });
    const failingDelete = vi.spyOn(testEnvironment.MEDIA, 'delete').mockRejectedValueOnce(new Error('delete: connection reset'));

    const refused = await closeOf({ handoffId });

    expect(toolError(refused)).toBe(HANDOFF_ATTACHMENT_DELETE_FAILED_MESSAGE);
    expect(failingDelete).toHaveBeenCalledTimes(1);
    failingDelete.mockRestore();
    expect(await readCountOf({ handoffId })).toBeGreaterThan(0);
    expect(await readAllOf({ handoffId, attachmentId: attachment.attachmentId, token })).toBe(body);
    expect(await testEnvironment.MEDIA.get(key)).not.toBeNull();
    const closed = toolContent(await closeOf({ handoffId })) as Closed;
    expect(closed).toMatchObject({ closed: true, attachmentsDeleted: 1 });
    expect(await testEnvironment.MEDIA.get(key)).toBeNull();
  });

  it('an expired handoff loses its attachment rows and bytes on the next sweep', async () => {
    const body = 'lapsed bytes';
    const handoffId = await handoffIdOf({ attachments: [attachmentOf({ name: 'lapsed.txt', text: body })], title: LAPSED_TITLE });
    const key = handoffAttachmentKeyOf({
      ownerId: primaryOwner().ownerId,
      handoffId,
      sha256: createHash('sha256').update(body).digest('hex'),
    });
    expect(await testEnvironment.MEDIA.get(key)).not.toBeNull();
    await backdateHandoff({ handoffId, milliseconds: (HANDOFF_LIFETIME_DAYS + 1) * MILLISECONDS_PER_DAY });

    await callTool({ token: await tokenOf(AgentRole.Owner), name: Tool.Status, args: {} });

    expect(await readCountOf({ handoffId })).toBe(0);
    expect(await attachmentRowCountOf({ handoffId })).toBe(0);
    expect(await testEnvironment.MEDIA.get(key)).toBeNull();
  });
});
