# Claude on the web, desktop and iOS

Claude on claude.ai, Claude Desktop and the iOS app share one connector. You add it once, on the web or in the desktop app, and it is available in the others. The connection is made from Anthropic's cloud, so the address must be reachable from the internet.

## Add the connector (Pro, Max, Ultra)

1. Open [claude.ai/customize/connectors](https://claude.ai/customize/connectors) (or Settings, then Connectors).
2. Click `+ Add`, then `Add custom connector`.
3. Paste your address exactly as the operator gave it, `https://<your-domain>/mcp`, including the `/mcp` path. Click `Continue`.
4. Check the name Claude filled in.
5. Under `Sign-in method`, pick `OAuth`. If the page asks for a client ID or secret, ask your operator which one to use.
6. Click `Add`.
7. Connect it from the connectors page. The sign-in page opens on your akasha: sign in with your passkey and pick the role this client gets. See [Get access](../connect-your-ai.md#get-access).

To use it in a chat, click `+` in the message box, then `Connectors`, and turn akasha on for that chat.

On iOS, the connector appears in the same list once it is added on the web or in Claude Desktop. The article that describes these steps gives no separate iOS steps.

## Team and Enterprise

An owner of the organization adds the connector under `Organization settings`, then `Connectors`. Members then click `Connect` on it and sign in with their own passkey.

## Limits

- Free accounts can add one custom connector.
- The server must answer on public HTTPS, port 443. An address with another port does not connect.
- Claude asks before a tool runs, but in Research mode it can call connector tools without asking. Claude's documentation advises turning write tools off in Research mode.

## Check it

Start a new chat with the akasha connector on and ask: "what do you remember about my open commitments?" Claude should call `brief` and answer from what the server returns, citing the source.
