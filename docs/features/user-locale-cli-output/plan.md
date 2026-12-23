# Plan

- [x] `status` returns `userLocale` from the request context (`apps/server/src/harness-tools.ts`).
- [x] The command line reads it with an explicit fallback when absent (`tools/cli/src/whoami-command.ts`).
- [x] `whoami` shows the language and time zone with catalogue labels.
- [ ] Parameterised catalogue entries for the report lines (follow-up).

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| An older server omits `userLocale` | The command line shows en-US and UTC for an owner who set pt-BR | Fallback test in `whoami-command.test.ts` | Remove the fallback once every server returns the field |
