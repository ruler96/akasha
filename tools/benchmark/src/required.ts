export function required<Value>({ value, name }: { value: Value | undefined; name: string }): Value {
  if (value === undefined) throw new Error(`Missing ${name}`);
  return value;
}
