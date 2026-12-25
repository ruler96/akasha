import { SymlinkPolicy, type FileSystem, type GoldItem, type MediaType } from '@akasha/core';
import { GOLD_PATH } from './paths';

export type InputItem = { id: string; mediaType: MediaType; text: string };

export async function loadGold({ fileSystem }: { fileSystem: FileSystem }): Promise<GoldItem[]> {
  return JSON.parse(await fileSystem.readText({ path: GOLD_PATH, symlinkPolicy: SymlinkPolicy.Follow })) as GoldItem[];
}

export function toInputItem({ item }: { item: GoldItem }): InputItem {
  return { id: item.id, mediaType: item.mediaType, text: item.groundTruthText };
}
