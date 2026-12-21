# Claude Code

Two ways to connect: the plugin (recommended: it adds the skills and a start-of-session hook) or a plain MCP server.

## With the plugin

1. Add the marketplace from the public akasha repository: `/plugin marketplace add ruler96/akasha`.
2. Install the plugin: `/plugin install akasha@akasha`.
3. Enable it. Claude Code asks for the MCP address of your akasha (`https://<your-domain>/mcp`). Type it.
4. Run `/mcp`, pick `akasha` and sign in. Claude Code opens the sign-in page; sign in with your passkey and pick the role this client gets. See [Get access](../connect-your-ai.md#get-access) for the roles.

The plugin brings the skills `akasha-recall`, `akasha-remember`, `akasha-review` and `akasha-handoff`, and a `SessionStart` hook that asks the model to call `brief` before the first answer. The hook stores no token; see [ADR 0011](../adr/0011-hook-authentication.md).

## Without the plugin

Run one command with your address:

```bash
claude mcp add --transport http akasha https://<your-domain>/mcp
```

Then run `/mcp`, pick `akasha` and sign in as above. Without the plugin there are no skills and no start-of-session hook: the model reads the server instructions and calls `brief` only when you ask.

## Check it

Ask the model: "what does akasha say about the open commitments?" It should call `brief` or `open_commitments` and cite what it found. If it says the tools are not available, run `/mcp` and sign in again.
