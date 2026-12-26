import type { Domain, Sensitivity } from '@akasha/core';

export type NamedEntity = { id: number; domain: Domain; sensitivity: Sensitivity };

export type EntityTestPort = {
  distinctEntityCount({ name }: { name: string }): Promise<number>;
  boxSlugsOfName({ name }: { name: string }): Promise<string[]>;
  mergeCandidateCount(): Promise<number>;
  mergeCandidateReasons(): Promise<string[]>;
  namedEntities({ name }: { name: string }): Promise<NamedEntity[]>;
  factSubjectIds({ predicate }: { predicate: string }): Promise<number[]>;
  entityCount({ entityIds }: { entityIds: number[] }): Promise<number>;
  commitmentOwnerIds({ description }: { description: string }): Promise<number[]>;
  entityCountOfName({ name }: { name: string }): Promise<number>;
  nameCount({ name }: { name: string }): Promise<number>;
  namesIn({ names }: { names: string[] }): Promise<string[]>;
  namesLike({ pattern }: { pattern: string }): Promise<string[]>;
  originSourceIdsOfName({ name }: { name: string }): Promise<string[]>;
  aliasCountIn({ aliases }: { aliases: string[] }): Promise<number>;
  aliasCountOfOrigin({ sourceId }: { sourceId: string }): Promise<number>;
  aliasCountLike({ pattern }: { pattern: string }): Promise<number>;
  factCountOutsideSource({ predicate, sourceId }: { predicate: string; sourceId: string }): Promise<number>;
  sourceCountOfTitle({ title }: { title: string }): Promise<number>;
  addAliasOfNamedEntity({ name, alias, sourceId }: { name: string; alias: string; sourceId: string }): Promise<void>;
};
