export const BRAIN_INVENTORY_COUNT_MISSING_MESSAGE = 'Counting the sources returned no row';

export type BrainInventory = {
  sourceCount(): Promise<number>;
  mediaSha256s(): Promise<string[]>;
};
