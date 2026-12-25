import { MediaType, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { chooseBox, ingestSource, IntakeStatus } from '../src/source-intake';
import { withBrain } from './adapters/brain';
import { intakeRoleContextOf, INTAKE_MODEL } from './intake-role-context';
import { primaryOwner } from './owners';

const WORK_BOX = 'work-personal';
const INTAKE_TEXT = 'Maria prefers the morning call on Tuesdays';
const RANDOM_SOURCE_ID = 'random-source-id';
const UNUSED_VERIFIER = {
  verify: () => Promise.reject(new Error('not verified in this test')),
  estimateCostUsd: () => 0,
  costOfUsage: () => 0,
};

describe('source intake reads source ids from the injected random source', () => {
  it('stores a remembered source under the id the context random returns', async () => {
    const outcome = await withBrain({
      owner: primaryOwner(),
      work: async (database, _storage, repositories) => {
        const context = intakeRoleContextOf({
          database,
          repositories,
          random: { uuid: () => RANDOM_SOURCE_ID, fraction: () => 0, bytes: ({ length }: { length: number }) => new Uint8Array(length) },
          sourceVerifier: UNUSED_VERIFIER,
        });
        const choice = await chooseBox({ boxRepository: context.boxRepository, scope: context.scope, slug: WORK_BOX });
        if (choice.box === null) throw new Error(choice.message);
        return ingestSource({
          context,
          tool: Tool.Remember,
          box: choice.box,
          text: INTAKE_TEXT,
          sourceType: MediaType.Note,
          title: 'Morning call',
          occurredAt: null,
          url: null,
          model: INTAKE_MODEL,
          proposedSensitivity: Sensitivity.Personal,
          classification: null,
          provenance: null,
          shouldVerify: false,
        });
      },
    });
    expect(outcome).toMatchObject({ status: IntakeStatus.Created, sourceId: RANDOM_SOURCE_ID });
  });
});
