import { describe, expect, it } from 'vitest';
import {
  allowedBoxesOf,
  boxesOfSelection,
  connectionBoxStateOf,
  ConnectionBoxMode,
  ConnectionBoxState,
  generateApprovalId,
  isDiscoverableBox,
  isSelectedOwner,
  isWidening,
  SelectionOutcome,
} from './connection-boxes';
import { AgentRole, Domain, Sensitivity } from './contract';
import { APPROVAL_ID_BYTES, DATABASE_TRUE, DATABASE_FALSE } from './constants';
import { ByteEncoding, textOfBytes } from './byte-text';
import type { BoxRecord } from './types/boxes.types';
import type { Random } from './random-port';
import { CONNECTION_BOX_PROTOCOL } from './prompts/connection-box.prompt';

function boxOf({
  slug,
  restricted = DATABASE_FALSE,
  archivedAt = null,
}: {
  slug: string;
  restricted?: number;
  archivedAt?: string | null;
}): BoxRecord {
  return { id: 1, slug, name: slug, description: null, domain: Domain.Work, sensitivity: Sensitivity.Public, restricted, archivedAt };
}

describe('connection box selection', () => {
  it('an unanswered connection reaches every non-restricted box and reports the unanswered state', () => {
    expect(allowedBoxesOf({ selection: null })).toBeNull();
    expect(connectionBoxStateOf({ selection: null })).toBe(ConnectionBoxState.Unanswered);
  });

  it('mode all is the null set and mode selected is the stored list', () => {
    expect(allowedBoxesOf({ selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBeNull();
    expect(allowedBoxesOf({ selection: { mode: ConnectionBoxMode.Selected, boxes: ['career'] } })).toEqual(['career']);
    expect(connectionBoxStateOf({ selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBe(ConnectionBoxState.All);
    expect(connectionBoxStateOf({ selection: { mode: ConnectionBoxMode.Selected, boxes: ['career'] } })).toBe(ConnectionBoxState.Selected);
  });

  it('the protocol names both tools, the three options and the never-ask-again rule', () => {
    expect(CONNECTION_BOX_PROTOCOL).toContain('connection_setup');
    expect(CONNECTION_BOX_PROTOCOL).toContain('set_connection_boxes');
    expect(CONNECTION_BOX_PROTOCOL).toContain('1) no restrictions');
    expect(CONNECTION_BOX_PROTOCOL).toContain('2) only some boxes');
    expect(CONNECTION_BOX_PROTOCOL).toContain('3) everything except some boxes');
    expect(CONNECTION_BOX_PROTOCOL).toContain('never ask again');
  });
});

describe('connection box policies', () => {
  it('lists the boxes of a selection, and none without one', () => {
    expect(boxesOfSelection({ selection: null })).toEqual([]);
    expect(boxesOfSelection({ selection: { mode: ConnectionBoxMode.Selected, boxes: ['work'] } })).toEqual(['work']);
  });

  it('is widening when the owner adds a box the stored selection lacks, or moves to all boxes', () => {
    const stored = { mode: ConnectionBoxMode.Selected, boxes: ['work'] };
    expect(isWidening({ stored, selection: { mode: ConnectionBoxMode.Selected, boxes: ['work', 'home'] } })).toBe(true);
    expect(isWidening({ stored, selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBe(true);
    expect(isWidening({ stored, selection: { mode: ConnectionBoxMode.Selected, boxes: ['work'] } })).toBe(false);
    expect(isWidening({ stored: null, selection: { mode: ConnectionBoxMode.Selected, boxes: ['work'] } })).toBe(false);
  });

  it('is never widening once the stored selection is all boxes', () => {
    expect(isWidening({ stored: { mode: ConnectionBoxMode.All, boxes: [] }, selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBe(
      false,
    );
  });

  it('marks only an owner with a selected set as a limited owner', () => {
    const selected = { mode: ConnectionBoxMode.Selected, boxes: [] };
    expect(isSelectedOwner({ role: AgentRole.Owner, selection: selected })).toBe(true);
    expect(isSelectedOwner({ role: AgentRole.Owner, selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBe(false);
    expect(isSelectedOwner({ role: AgentRole.Owner, selection: null })).toBe(false);
  });

  it('discovers the open boxes and the ones the selection already holds, and nothing else', () => {
    const selection = { mode: ConnectionBoxMode.Selected, boxes: ['held'] };
    expect(isDiscoverableBox({ box: boxOf({ slug: 'open' }), selection })).toBe(true);
    expect(isDiscoverableBox({ box: boxOf({ slug: 'held', restricted: DATABASE_TRUE }), selection })).toBe(true);
    expect(isDiscoverableBox({ box: boxOf({ slug: 'secret', restricted: DATABASE_TRUE }), selection })).toBe(false);
    expect(isDiscoverableBox({ box: boxOf({ slug: 'old', archivedAt: '2026-01-01T00:00:00.000Z' }), selection })).toBe(false);
  });

  it('generates an approval id from the approval id bytes, as base64url text', () => {
    const bytes = new Uint8Array(APPROVAL_ID_BYTES).fill(7);
    const lengths: number[] = [];
    const random: Random = {
      uuid: () => 'uuid',
      fraction: () => 0,
      bytes: ({ length }) => {
        lengths.push(length);
        return bytes;
      },
    };
    expect(generateApprovalId({ random })).toBe(textOfBytes({ bytes, encoding: ByteEncoding.Base64Url }));
    expect(lengths).toEqual([APPROVAL_ID_BYTES]);
  });

  it('names the selection outcomes the way the protocol reports them', () => {
    expect(SelectionOutcome.Stored).toBe('stored');
    expect(SelectionOutcome.ApprovalRequired).toBe('approval_required');
    expect(SelectionOutcome.BoxNotFound).toBe('box_not_found');
  });
});
