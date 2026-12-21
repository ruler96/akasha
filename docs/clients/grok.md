# Grok on the web and mobile

Status: to confirm. The steps for adding a custom connector in Grok are not yet verified. The connectors page at grok.com could not be read when this guide was written, so no menu path is given here. Check the steps on your screen before you rely on this guide.

## What akasha needs from a connector

- A remote MCP server at `https://<your-domain>/mcp`, on public HTTPS port 443.
- Sign-in with OAuth. You sign in with your passkey and pick the role this client gets. See [Get access](../connect-your-ai.md#get-access).
- Write tools work only if the connection's role allows writes. A role that cannot write still recalls.

## Custom instructions

Grok may not read the server instructions that akasha sends. If it does not call `brief` or search before answering, paste the text in [Custom instructions](custom-instructions.md) into the instructions of the Grok Bot or routine you use.

## Check it

Ask Grok: "use akasha to show my open commitments". It should call `open_commitments` and answer from the server's reply. If it does not call any akasha tool, the connector is not connected: check the address and sign in again.
