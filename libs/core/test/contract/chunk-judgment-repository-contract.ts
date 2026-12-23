import { expect, it } from 'vitest';
import { ChunkKind } from '../../src/chunk-kind';
import { ChunkJudgmentStage, type ChunkJudgment, type ChunkJudgmentRepository } from '../../src/chunk-judgment';
import type { UnitOfWork } from '../../src/unit-of-work';

export type ChunkJudgmentRepositoryFixture = {
  repository: ChunkJudgmentRepository;
  unitOfWork: UnitOfWork;
  seedSource: ({ sourceId }: { sourceId: string }) => Promise<void>;
};

const SOURCE_ID = 'contract-source';
const PROMPT_VERSION = 'contract-prompt';
const JUDGMENT_AT = '2026-12-20T10:00:00.000Z';
const LATER = '2026-12-20T11:00:00.000Z';

function judgmentOf(overrides: Partial<ChunkJudgment> = {}): ChunkJudgment {
  return {
    sourceId: SOURCE_ID,
    windowIndex: 0,
    windowSha256: 'a'.repeat(64),
    kind: ChunkKind.Conversation,
    injectionSignal: false,
    stage: ChunkJudgmentStage.Full,
    model: 'contract-model',
    promptVersion: PROMPT_VERSION,
    judgedAt: JUDGMENT_AT,
    ...overrides,
  };
}

export function runChunkJudgmentRepositoryContract({
  createFixture,
}: {
  createFixture: () => Promise<ChunkJudgmentRepositoryFixture>;
}): void {
  it('finds the judgment saved under the same key', async () => {
    const { repository, unitOfWork, seedSource } = await createFixture();
    await seedSource({ sourceId: SOURCE_ID });
    await unitOfWork.commit({ operations: [repository.saveOperation(judgmentOf({ injectionSignal: true }))] });
    expect(await repository.find(judgmentOf())).toEqual(judgmentOf({ injectionSignal: true }));
  });

  it('keeps the first judgment when the same key is saved again, and never duplicates it', async () => {
    const { repository, unitOfWork, seedSource } = await createFixture();
    await seedSource({ sourceId: SOURCE_ID });
    await unitOfWork.commit({ operations: [repository.saveOperation(judgmentOf())] });
    await unitOfWork.commit({ operations: [repository.saveOperation(judgmentOf({ kind: ChunkKind.Legal, judgedAt: LATER }))] });
    expect(await repository.find(judgmentOf())).toEqual(judgmentOf());
  });

  it('does not find a judgment made under another prompt version', async () => {
    const { repository, unitOfWork, seedSource } = await createFixture();
    await seedSource({ sourceId: SOURCE_ID });
    await unitOfWork.commit({ operations: [repository.saveOperation(judgmentOf({ promptVersion: 'older-prompt' }))] });
    expect(await repository.find(judgmentOf())).toBeNull();
  });
}
