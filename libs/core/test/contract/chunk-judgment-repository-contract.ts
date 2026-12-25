import { describe, expect, it } from 'vitest';
import { ChunkKind } from '../../src/chunk-kind';
import { ChunkJudgmentStage } from '../../src/chunk-judgment';
import type { ChunkJudgmentRepository } from '../../src/chunk-judgment-port';
import type { ChunkJudgment } from '../../src/types/chunk-judgment.types';
import type { UnitOfWork } from '../../src/types/unit-of-work.types';

export type ChunkJudgmentFixture = { repository: ChunkJudgmentRepository; unitOfWork: UnitOfWork };

const JUDGMENT: ChunkJudgment = {
  sourceId: 'source-a',
  windowIndex: 0,
  windowSha256: 'hash-a',
  kind: ChunkKind.Conversation,
  injectionSignal: false,
  stage: ChunkJudgmentStage.Sample,
  model: 'judge',
  promptVersion: 'v1',
  judgedAt: '2026-12-23T00:00:00.000Z',
};

export function describeChunkJudgmentRepositoryContract({ fixtureOf }: { fixtureOf: () => ChunkJudgmentFixture }): void {
  describe('chunk judgment repository contract', () => {
    it('finds nothing before a judgment is saved', async () => {
      expect(await fixtureOf().repository.find(JUDGMENT)).toBeNull();
    });

    it('finds a saved judgment by its full key', async () => {
      const { repository, unitOfWork } = fixtureOf();
      await unitOfWork.commit({ operations: [repository.saveOperation(JUDGMENT)] });
      expect(await repository.find(JUDGMENT)).toEqual(JUDGMENT);
    });

    it.each([
      ['another stage', { stage: ChunkJudgmentStage.Full }],
      ['another window', { windowIndex: 1 }],
      ['another window text', { windowSha256: 'hash-b' }],
      ['another prompt version', { promptVersion: 'v2' }],
      ['another source', { sourceId: 'source-b' }],
    ])('does not find the judgment for %s', async (_, change) => {
      const { repository, unitOfWork } = fixtureOf();
      await unitOfWork.commit({ operations: [repository.saveOperation(JUDGMENT)] });
      expect(await repository.find({ ...JUDGMENT, ...change })).toBeNull();
    });

    it('counts the winning judgment of each chunk by kind and injection signal', async () => {
      const { repository, unitOfWork } = fixtureOf();
      await unitOfWork.commit({
        operations: [
          repository.saveOperation(JUDGMENT),
          repository.saveOperation({ ...JUDGMENT, kind: ChunkKind.Legal, stage: ChunkJudgmentStage.Full }),
          repository.saveOperation({ ...JUDGMENT, windowIndex: 1, windowSha256: 'hash-b', kind: ChunkKind.Code }),
          repository.saveOperation({ ...JUDGMENT, windowIndex: 2, windowSha256: 'hash-c', injectionSignal: true }),
        ],
      });
      expect(await repository.countWinningByKind()).toEqual(
        expect.arrayContaining([
          { kind: ChunkKind.Legal, injectionSignal: false, count: 1 },
          { kind: ChunkKind.Code, injectionSignal: false, count: 1 },
          { kind: ChunkKind.Conversation, injectionSignal: true, count: 1 },
        ]),
      );
      expect(await repository.countWinningByKind()).toHaveLength(3);
    });
  });
}
