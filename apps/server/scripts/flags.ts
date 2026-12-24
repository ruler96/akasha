export function readFlagValue({ args, flag }: { args: string[]; flag: string }): string | null {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  if (value === undefined) throw new Error(`${flag} needs a value`);
  return value;
}
