type Budget<Item> = { kept: Item[]; used: number };

export function withinBudget<Item>({ items, budget }: { items: Item[]; budget: number }): Budget<Item> {
  return items.reduce<Budget<Item>>(
    (accumulated, item) => {
      const used = accumulated.used + JSON.stringify(item).length;
      if (used > budget) return accumulated;
      return { kept: [...accumulated.kept, item], used };
    },
    { kept: [], used: 0 },
  );
}
