export function redirectHostOf({ redirectUri }: { redirectUri: string | undefined }): string | null {
  if (redirectUri === undefined) return null;
  return new URL(redirectUri).hostname;
}
