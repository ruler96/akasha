const ARGUMENT_SEPARATOR = '--';

export function failureMessageOf({ error, fallback }: { error: unknown; fallback: string }): string {
  return error instanceof Error ? error.message : fallback;
}

export const OWNER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function argumentsAfterSeparator({ args }: { args: string[] }): string[] {
  return args.filter((argument, index) => !(index === 0 && argument === ARGUMENT_SEPARATOR));
}

export function valueAfter({ args, flag }: { args: string[]; flag: string }): string | null {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  if (value === undefined || value.startsWith(ARGUMENT_SEPARATOR)) throw new Error(`${flag} needs a value`);
  return value;
}

export function unknownArgumentsOf({
  args,
  valueFlags,
  switchFlags,
}: {
  args: string[];
  valueFlags: string[];
  switchFlags: string[];
}): string[] {
  const knownFlags = [...valueFlags, ...switchFlags];
  return args.filter((argument, index) => {
    const previous = args[index - 1];
    const isFlagValue = previous !== undefined && valueFlags.includes(previous);
    return !isFlagValue && !knownFlags.includes(argument);
  });
}
