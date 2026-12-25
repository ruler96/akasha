
export type BrainInventory = {
  sourceCount(): Promise<number>;
  mediaSha256s(): Promise<string[]>;
};
