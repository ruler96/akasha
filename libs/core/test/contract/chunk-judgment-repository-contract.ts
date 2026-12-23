import { describe, expect, it } from 'vitest';
import { ChunkKind } from '../../src/chunk-kind';
import { ChunkJudgmentStage, type ChunkJudgment, type ChunkJudgmentRepository } from '../../src/chunk-judgment';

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

export function describeChunkJudgmentRepositoryContract({ repositoryOf }: { repositoryOf: () => ChunkJudgmentRepository }): void {
  describe('chunk judgment repository contract', () => {
    it('finds nothing before a judgment is saved', async () => {
      expect(await repositoryOf().find(JUDGMENT)).toBeNull();
    });

    it('finds a saved judgment by its full key', async () => {
      const repository = repositoryOf();
      await repository.save(JUDGMENT);
      expect(await repository.find(JUDGMENT)).toEqual(JUDGMENT);
    });

    it.each([
      ['another stage', { stage: ChunkJudgmentStage.Full }],
      ['another window', { windowIndex: 1 }],
      ['another window text', { windowSha256: 'hash-b' }],
      ['another prompt version', { promptVersion: 'v2' }],
      ['another source', { sourceId: 'source-b' }],
    ])('does not find the judgment for %s', async (_, change) => {
      const repository = repositoryOf();
      await repository.save(JUDGMENT);
      expect(await repository.find({ ...JUDGMENT, ...change })).toBeNull();
    });
  });
}
