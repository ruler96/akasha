const FILE_NOT_FOUND_CODE = 'ENOENT';

export function isMissingFile({ error }: { error: unknown }): boolean {
  return error instanceof Error && 'code' in error && error.code === FILE_NOT_FOUND_CODE;
}
