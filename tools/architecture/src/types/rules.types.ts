import type { Rule, RatchetOwner } from '../rules';

export type Violation = { file: string; rule: Rule; detail: string };
export type AllowEntry = { file: string; rule: Rule; detail: string; area: string; adr: string };
export type RatchetEntry = { file: string; rule: Rule; owner: RatchetOwner; count: number };
export type Report = { unallowed: Violation[]; staleEntries: AllowEntry[]; ratchetStale: RatchetEntry[] };

import ts from 'typescript-ast';

export type ManifestEntry = { file: string; text: string };

export type PackageEntryManifest = { main?: string; exports?: string | Record<string, string> };

export type WranglerDeclarations = {
  durable_objects?: { bindings: { class_name: string }[] };
  containers?: { class_name: string }[];
};

export type ModuleSpecifierDeclaration = { specifier: string; isTypeOnly: boolean };

export type ModuleUse = { importer: string; module: string; name: string };

export type PromptScope = { declarations: Map<string, ts.Expression>; imported: Set<string> };
