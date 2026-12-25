export enum ExtensionOrigin {
  Prefix = 'chrome-extension://',
}

export function isExtensionOriginOf({ origin }: { origin: string | null }): boolean {
  if (origin === null) return false;
  return origin.startsWith(ExtensionOrigin.Prefix);
}
