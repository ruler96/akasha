# Plan

- [x] Inject the text ceiling with the production constant as default.
- [x] Shrink the split test fixture to 100-byte ceiling and 60-byte pages.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A caller passes a non-positive ceiling | Every page is split into its own part | Split test | Validate the option at the boundary if it ever becomes configurable |
