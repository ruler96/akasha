import type { BrainTable } from './enums';

export type BrainTablePort = {
  countRows({ table }: { table: BrainTable }): Promise<number>;
};
