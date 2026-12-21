# @akasha/jev-client

The HTTP side of the Jev verifier: posts a Jev body to TypeSafe System One through an injected transport, bounds the response, and retries a refused request once with a shorter text. The pure parts (body, decision, costs, error mapping) stay in `@akasha/core`.
