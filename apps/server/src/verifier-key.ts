export function verifierKeyOf({ value }: { value: string | undefined }): string | null {
  if (value === undefined) return null;
  const key = value.trim();
  if (key === '') return null;
  return key;
}
