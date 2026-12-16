export function verifierKeyOf({ value }: { value: string | undefined }): string | null {
  if (value === undefined || value === '') return null;
  return value;
}
