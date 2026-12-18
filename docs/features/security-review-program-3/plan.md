# Plan

Each finding is one red commit (the test) and one fix commit, in the order of the spec table.

- [x] HIGH 1: ADR 0020 and the spec, then the held tests, then the core and runner change.
- [x] MEDIUM 2: the injection tests, then the flag and the surfacing.
- [x] MEDIUM 3: the preparer tests, then the sniffer, the whitelist and the timeout; the container tests, then the policy, the user and the body bound. Image built with the docker shim and run over HTTP.
- [x] LOW 4: the timeout and the container guards with the MEDIUM 3 commits.
- [x] LOW 5: the entity tests, then the Map and the code point check.
- [x] LOW 6: the rendition tests, then the two refusals.
- [x] LOW 7: the redaction tests, then the pattern and the tool error path.

Failure modes:

| Step | What breaks | Signal | Back out |
| ---- | ----------- | ------ | -------- |
| Held migration | Existing brains lose media jobs | The media migration test and the restore round trip | Revert the schema entry; it is append-only |
| Type check | A legitimate file with an unlisted container is refused | A job fails with `media type check failed` | Add its family to the mime table |
| ImageMagick policy | A converter needs a coder not on the list | `not allowed by the security policy` in a job reason | Add the coder to the allow list |
| Non-root | `/work` is not writable | `EACCES` in the probe; a 400 on delete | Re-create `/work` owned by `node` |
