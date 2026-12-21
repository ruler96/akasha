import { StorageKey } from './constants';

export async function localValueOf<Value>({ key }: { key: StorageKey }): Promise<Value | undefined> {
  const stored = await chrome.storage.local.get(key);
  return stored[key] as Value | undefined;
}

export async function sessionValueOf<Value>({ key }: { key: StorageKey }): Promise<Value | undefined> {
  const stored = await chrome.storage.session.get(key);
  return stored[key] as Value | undefined;
}
