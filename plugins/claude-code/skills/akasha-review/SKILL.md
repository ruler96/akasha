---
name: akasha-review
description: Use when the user asks for a review of akasha, or to work the enrichment queue and the proposals that wait for the owner.
---

Follow the akasha memory protocol (MCP resource `akasha://protocol/memory`).

1. Call `brief` to see how many items wait.
2. Call `pending_enrichment` at most once per session and send `submit_enrichment` for each item using only what its text says.
3. On an owner connection, walk the user through each proposed fact with `review_fact` and each proposed relationship with `review_relationship`, one at a time, applying only the verdicts the user gives.
4. On any other connection, list what waits and tell the user to review it from an owner connection.
