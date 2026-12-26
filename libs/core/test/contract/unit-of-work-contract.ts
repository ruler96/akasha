import { expect, it } from 'vitest';
import type { WriteOperation } from '../../src/types/unit-of-work.types';
import type { UnitOfWork } from '../../src/unit-of-work-port';

export type UnitOfWorkFixture = {
  unitOfWork: UnitOfWork;
  insertOperation: ({ key }: { key: string }) => WriteOperation;
  failingOperation: () => WriteOperation;
  storedKeys: () => Promise<string[]>;
};

export function runUnitOfWorkContract({ createFixture }: { createFixture: () => Promise<UnitOfWorkFixture> }): void {
  it('commits every operation of a batch', async () => {
    const { unitOfWork, insertOperation, storedKeys } = await createFixture();
    await unitOfWork.commit({ operations: [insertOperation({ key: 'a' }), insertOperation({ key: 'b' })] });
    expect((await storedKeys()).sort()).toEqual(['a', 'b']);
  });

  it('commits an empty batch without effect', async () => {
    const { unitOfWork, storedKeys } = await createFixture();
    await unitOfWork.commit({ operations: [] });
    expect(await storedKeys()).toEqual([]);
  });

  it('rolls back every earlier operation of the batch when one fails', async () => {
    const { unitOfWork, insertOperation, failingOperation, storedKeys } = await createFixture();
    await expect(
      unitOfWork.commit({ operations: [insertOperation({ key: 'a' }), insertOperation({ key: 'b' }), failingOperation()] }),
    ).rejects.toThrow();
    expect(await storedKeys()).toEqual([]);
  });

  it('refuses an operation it did not plan and writes nothing', async () => {
    const { unitOfWork, insertOperation, storedKeys } = await createFixture();
    await expect(unitOfWork.commit({ operations: [insertOperation({ key: 'a' }), {}] })).rejects.toThrow();
    expect(await storedKeys()).toEqual([]);
  });
}
