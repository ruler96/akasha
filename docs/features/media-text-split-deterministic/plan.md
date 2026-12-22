# Plan

- [x] Inject the text ceiling as a required option; the roots pass the production constant.
- [x] Move the refusal test for a single page over the ceiling to the injected 100-byte ceiling.
- [x] Shrink the split test fixture to 100-byte ceiling and 60-byte pages.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A caller passes a non-positive ceiling | Every page is split into its own part | Split test | Validate the option at the boundary if it ever becomes configurable |
