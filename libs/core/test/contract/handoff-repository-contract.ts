import { expect, it } from 'vitest';
import { AgentRole, Domain, Sensitivity } from '../../src/contract';
import type { GrantScope } from '../../src/types/boxes.types';
import type { HandoffRepository } from '../../src/handoff-repository-port';
import type { NewHandoff } from '../../src/types/handoff-repository.types';
import type { WriteOperation } from '../../src/types/unit-of-work.types';
import type { UnitOfWork } from '../../src/unit-of-work-port';
import type { ContractBox } from './entity-repository-contract';
import { boxScopeOf } from '../../src/boxes';

export type HandoffRepositoryFixture = {
  repository: HandoffRepository;
  unitOfWork: UnitOfWork;
  failingOperation: () => WriteOperation;
  openBox: ContractBox;
  restrictedBox: ContractBox;
  archivedBox: ContractBox;
};

const SINCE = '2026-12-13T00:00:00.000Z';
const FIRST_AT = '2026-12-20T10:00:00.000Z';
const SECOND_AT = '2026-12-20T11:00:00.000Z';
const THIRD_AT = '2026-12-20T12:00:00.000Z';
const OWNER_GRANT: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const MENTOR_GRANT: GrantScope = { role: AgentRole.Mentor, allowedBoxes: null };
const HANDOFF_TITLE = 'Storage port';
const ALL_HANDOFFS = Number.MAX_SAFE_INTEGER;
const KEPT_PICKUPS = 2;

function handoffOf({ boxId, title, createdAt }: { boxId: number; title: string; createdAt: string }): NewHandoff {
  return {
    title,
    goal: 'goal',
    currentState: 'state',
    decisions: '[]',
    nextSteps: '[]',
    openQuestions: '[]',
    sourceIds: '[]',
    model: 'model-a',
    targetHint: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId,
    injectionSuspected: 0,
    createdAt,
  };
}

export function runHandoffRepositoryContract({ createFixture }: { createFixture: () => Promise<HandoffRepositoryFixture> }): void {
  it('lists open handoffs newest first with their slug and pickup count, and hides the ones before the since point', async () => {
    const { repository, openBox } = await createFixture();
    const firstId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: 'Old', createdAt: '2026-12-01T00:00:00.000Z' }),
    });
    const secondId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    const listed = await repository.visibleHandoffs({
      boxScope: boxScopeOf({ scope: OWNER_GRANT }),
      beforeId: ALL_HANDOFFS,
      limit: 10,
      since: SINCE,
    });

    expect(listed.map(({ id, title, boxSlug: slug, pickupCount }) => ({ id, title, slug, pickupCount }))).toEqual([
      { id: secondId, title: HANDOFF_TITLE, slug: openBox.slug, pickupCount: 0 },
    ]);
    expect(firstId).toBeLessThan(secondId);
  });

  it('reads one visible handoff and counts the open ones', async () => {
    const { repository, openBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    expect((await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), handoffId, since: SINCE }))?.title).toBe(
      HANDOFF_TITLE,
    );
    expect(await repository.openHandoffCount({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), since: SINCE })).toBe(1);
  });

  it('supersedes the open handoffs of the same title in the same box', async () => {
    const { repository, openBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    await repository.supersedeOpenHandoffs({ boxId: openBox.id, title: HANDOFF_TITLE, at: SECOND_AT });

    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), handoffId, since: SINCE })).toBeNull();
    expect(await repository.openHandoffCount({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), since: SINCE })).toBe(0);
  });

  it('keeps only the newest pickups up to the limit, oldest first', async () => {
    const { repository, unitOfWork, openBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    for (const model of ['model-a', 'model-b', 'model-c']) {
      await unitOfWork.commit({ operations: [repository.recordPickupOperation({ handoffId, model, at: THIRD_AT, keep: KEPT_PICKUPS })] });
    }

    expect((await repository.pickups({ handoffId })).map(({ model }) => model)).toEqual(['model-b', 'model-c']);
  });

  it('hides the handoffs of a restricted box from a grant without a box list, and shows them to the owner', async () => {
    const { repository, restrictedBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: restrictedBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    expect((await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), handoffId, since: SINCE }))?.boxSlug).toBe(
      restrictedBox.slug,
    );
    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }), handoffId, since: SINCE })).toBeNull();
    expect(await repository.openHandoffCount({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }), since: SINCE })).toBe(0);
  });

  it('hides the handoffs of an archived box from a mentor, and shows them to the owner', async () => {
    const { repository, archivedBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: archivedBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    expect((await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), handoffId, since: SINCE }))?.boxSlug).toBe(
      archivedBox.slug,
    );
    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }), handoffId, since: SINCE })).toBeNull();
  });

  it('shows a restricted box handoff only to a grant that names the box', async () => {
    const { repository, restrictedBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: restrictedBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });
    const unlockedGrant: GrantScope = { role: AgentRole.Mentor, allowedBoxes: [restrictedBox.slug] };

    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }), handoffId, since: SINCE })).toBeNull();
    expect((await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: unlockedGrant }), handoffId, since: SINCE }))?.boxSlug).toBe(
      restrictedBox.slug,
    );
  });

  it('closes a visible handoff through a unit of work and hides it afterwards', async () => {
    const { repository, unitOfWork, openBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    await unitOfWork.commit({
      operations: [repository.closeOperation({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), handoffId, at: SECOND_AT })],
    });

    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), handoffId, since: SINCE })).toBeNull();
  });

  it('records no pickup when the batch it belongs to fails', async () => {
    const { repository, unitOfWork, failingOperation, openBox } = await createFixture();
    const handoffId = await repository.insertHandoff({
      handoff: handoffOf({ boxId: openBox.id, title: HANDOFF_TITLE, createdAt: FIRST_AT }),
    });

    await expect(
      unitOfWork.commit({
        operations: [
          repository.recordPickupOperation({ handoffId, model: 'model-a', at: THIRD_AT, keep: KEPT_PICKUPS }),
          failingOperation(),
        ],
      }),
    ).rejects.toThrow();
    expect(await repository.pickups({ handoffId })).toEqual([]);
  });
}
