import {
  MediaType,
  ProviderFailureKind,
  Sensitivity,
  Tool,
  TransientVerificationError,
  VerificationLanguage,
  VerificationVerdictStatus,
  type VerificationVerdict,
  type Verifier,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { mediaVerifierOf } from '../src/media-verifier';
import { chooseBox, ingestSource, IntakeStatus } from '../src/source-intake';
import { withBrain } from './adapters/brain';
import { intakeRoleContextOf, INTAKE_MODEL } from './intake-role-context';
import { primaryOwner } from './owners';

const WORK_BOX = 'work-personal';
const INTAKE_TEXT = 'Pedir o orcamento da pintura.';
const SOURCE_ID = 'failed-verdict-source-id';
const FAILED_VERDICT: VerificationVerdict = {
  status: VerificationVerdictStatus.Failed,
  failureKind: ProviderFailureKind.RateLimited,
  detail: null,
  retryAfterMilliseconds: null,
};

function verifierReturning({ verdict }: { verdict: VerificationVerdict }): Verifier {
  return { verify: async () => verdict, estimateCostUsd: () => 0, costOfUsage: () => 0 };
}

describe('a failed verification leaves the source unverified on intake', () => {
  it('stores the source with its verification requested and not verified', async () => {
    const outcome = await withBrain({
      owner: primaryOwner(),
      work: async (database, _storage, repositories) => {
        const context = intakeRoleContextOf({
          database,
          repositories,
          random: { uuid: () => SOURCE_ID, fraction: () => 0, bytes: ({ length }) => new Uint8Array(length) },
          sourceVerifier: verifierReturning({ verdict: FAILED_VERDICT }),
        });
        const choice = await chooseBox({ boxRepository: context.boxRepository, scope: context.scope, slug: WORK_BOX });
        if (choice.box === null) throw new Error(choice.message);
        const created = await ingestSource({
          context,
          tool: Tool.Remember,
          box: choice.box,
          text: INTAKE_TEXT,
          sourceType: MediaType.Note,
          title: 'Orcamento da pintura',
          occurredAt: null,
          url: null,
          model: INTAKE_MODEL,
          proposedSensitivity: Sensitivity.Personal,
          classification: null,
          provenance: null,
          shouldVerify: true,
        });
        const verification = await database.first<{ verified_at: string | null }>({
          sql: 'SELECT verified_at FROM source_verification WHERE source_id = ?',
          params: [SOURCE_ID],
        });
        return { created, verification };
      },
    });
    expect(outcome.created).toMatchObject({ status: IntakeStatus.Created, sourceId: SOURCE_ID });
    expect(outcome.verification).toEqual({ verified_at: null });
  });

  it('makes the media path throw for the same failed verdict, so the extraction retries', async () => {
    const verify = mediaVerifierOf({
      verifier: verifierReturning({ verdict: FAILED_VERDICT }),
      language: VerificationLanguage.Portuguese,
    });
    await expect(verify({ text: INTAKE_TEXT })).rejects.toThrow(TransientVerificationError);
  });
});
