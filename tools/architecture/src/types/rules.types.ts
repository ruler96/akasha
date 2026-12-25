import ts from 'typescript-ast';
import type { Rule, RatchetOwner } from '../rules';

export type AllowEntry = { file: string; rule: Rule; detail: string; area: string; adr: string };

export type RatchetEntry = { file: string; rule: Rule; owner: RatchetOwner; count: number };

export type ManifestEntry = { file: string; text: string };

export type PackageEntryManifest = { main?: string; exports?: string | Record<string, string> };

export type WranglerDeclarations = {
  durable_objects?: { bindings: { class_name: string }[] };
  containers?: { class_name: string }[];
};

export type ModuleSpecifierDeclaration = { specifier: string; isTypeOnly: boolean };

export type ModuleUse = { importer: string; module: string; name: string };

export type PromptScope = { declarations: Map<string, ts.Expression>; imported: Set<string> };
