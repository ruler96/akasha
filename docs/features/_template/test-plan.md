# Test plan: <Feature title>

Every checkbox states the input and the exact expected outcome. A ticked box carries evidence after ` — evidence: ` (commit hash, log path, counts).

## The failing test first

- [ ] `<path>::<name>` — input: <input>; expected: <exact outcome>
- [ ] Confirmed it fails for the right reason: <the failure message that proves the feature is missing, not the test broken>

## Unit

- [ ] `<path>::<name>` — input: <input>; expected: <exact outcome>
- [ ] Edge: empty / null / boundary — input: <value>; expected: <exact outcome>
- [ ] Edge: the error path, with the specific error — input: <value>; expected: <error type and message>

## Request level (the Worker, over HTTP or MCP)

- [ ] `<path>::<name>` — steps: <steps>; expected: <status, body, stored rows>
- [ ] Isolation: owner A tries owner B's data by id, search, timeline and tool; expected: nothing returned, same answer as "missing"
- [ ] Role and sensitivity: a role outside its domain or above its ceiling; expected: nothing returned
- [ ] Replay, expiry and revocation: <invite, code, token or grant>; expected: refused

## Edge cases found during execution

Empty on purpose. The tester adds one checkbox per new case (input, exact expected outcome) and a regression test for each.

## Adversarial review

The reviewer picks the three claims most likely to be wrong and tries to refute each.

- [ ] Claim 1: <claim> — attack: <how>; result: <refuted | held>
- [ ] Claim 2: <claim> — attack: <how>; result: <refuted | held>
- [ ] Claim 3: <claim> — attack: <how>; result: <refuted | held>

## Coverage honesty

What is not tested and why.

- <untested area> — <reason and the risk accepted>
