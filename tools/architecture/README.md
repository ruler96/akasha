# architecture

The architecture gate (ADR 0030). It checks the import direction between packages and the forbidden APIs outside the adapters and the composition root.

- `src/rules.ts`: the rules, as pure functions over a file's path and text.
- `src/repository.ts`: reads the workspace and reports what the rules find.
- `allow-list.json`: the existing exceptions, each with the ADR that accepts it. It only shrinks.
- `test/architecture.test.ts`: planted violations for every rule, then the repository scan.
