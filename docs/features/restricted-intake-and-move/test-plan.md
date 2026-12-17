# Test plan

- [ ] Import into a restricted box with floor above it: created, box sensitivity, divergence text, extra audit row
- [ ] Import into an open box with floor above it: still rejected with `suggestedBox`
- [ ] `move_sources` is listed for the owner only and refused to a limited owner connection
- [ ] Move keeps ids, media links, verification; rows land in the target box, domain and sensitivity
- [ ] Shared entity copied and staying facts keep the original; exclusive entity keeps its id
- [ ] Move back merges by name and leaves no orphan; foreign key check is empty
- [ ] Version chain moves together; collision, ambiguous reference, unchanged, missing, archived target, empty selection
- [ ] Lowered protection is audited
- [ ] CLI parsing, batching of 50, failures listed
