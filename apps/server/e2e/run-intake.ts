import {
  INTAKE_BLANK_BYTES,
  INTAKE_BLANK_MIME,
  INTAKE_BLANK_REFERENCE,
  INTAKE_UNSUPPORTED_BYTES,
  INTAKE_UNSUPPORTED_MIME,
  INTAKE_UNSUPPORTED_REFERENCE,
  type IntakeContract,
  type Toolbox,
} from './run-constants';
import { importOneItem, putBytes, queryRows } from './run-toolbox';
import { waitUntilSettled } from './run-settle';

export async function intakeContractOf({ toolbox, accessToken }: { toolbox: Toolbox; accessToken: string }): Promise<IntakeContract> {
  const unsupportedSha = await putBytes({ bytes: INTAKE_UNSUPPORTED_BYTES, mime: INTAKE_UNSUPPORTED_MIME, accessToken });
  const refusal = await importOneItem({
    toolbox,
    externalReference: INTAKE_UNSUPPORTED_REFERENCE,
    text: 'Nota de teste intake com anexo',
    media: [unsupportedSha],
  });
  const blankSha = await putBytes({ bytes: INTAKE_BLANK_BYTES, mime: INTAKE_BLANK_MIME, accessToken });
  const blank = await importOneItem({
    toolbox,
    externalReference: INTAKE_BLANK_REFERENCE,
    text: 'Nota de teste intake vazio',
    media: [blankSha],
  });
  if (blank.sourceId === null) throw new Error(`Import of the blank text failed: ${blank.reason}`);
  await waitUntilSettled({ ownerId: toolbox.ownerId, sourceId: blank.sourceId, sha256: blankSha });
  const blankJobs = await queryRows({
    ownerId: toolbox.ownerId,
    sql: 'SELECT status, last_error AS reason FROM media_jobs WHERE source_id = ?',
    params: [blank.sourceId],
  });
  return {
    unsupportedSha256: unsupportedSha,
    outcome: refusal.outcome,
    sourceId: refusal.sourceId,
    refusedMedia: refusal.refusedMedia,
    blankJobs: blankJobs.map((job) => ({ status: String(job.status), reason: job.reason === null ? null : String(job.reason) })),
  };
}
