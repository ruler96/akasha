# ChatGPT on the web and mobile

ChatGPT connects to akasha as a custom MCP server. The steps below follow OpenAI's developer page for connecting ChatGPT to an MCP server. Some points are not in that page and are marked as not verified.

## Add the server

1. Open [chatgpt.com/plugins](https://chatgpt.com/plugins).
2. Press the plus button, then `Add custom MCP server`.
3. Enter a name and a description that you will recognize.
4. Under `Connection`, choose the public endpoint and enter your address, `https://<your-domain>/mcp`, including the `/mcp` path. Do not choose `Tunnel`: akasha is already on the public internet.
5. Configure authentication (OAuth). Sign in with your passkey and pick the role this client gets. See [Get access](../connect-your-ai.md#get-access).
6. Review the risk warning, then press `I understand and want to continue`.
7. Press `Create as a plugin`.
8. Review the tools and metadata that ChatGPT found on the server.

After a change on the server, open the connection in ChatGPT Plugins and press `Refresh` to reload the tool list.

Account and workspace policies apply to adding and using custom MCP servers. If you cannot add the server, ask whoever administers your ChatGPT account.

## Not verified

These points are not in the page the steps came from, so check them on your screen before you rely on them:

- The developer-mode switch: whether it is needed to see `Add custom MCP server`, and where it is.
- Whether a Plus or Pro account can use write tools, or only read tools.
- The mobile app's steps. Use the web steps above on a browser first; the mobile app should then show the same connection.

## Check it

Ask ChatGPT: "use akasha to show my open commitments". It should call `open_commitments` and answer from the server's reply. If the tools are missing, refresh the connection as above.

Custom instructions that make ChatGPT call `brief`, search before it answers and remember durable facts are in [Custom instructions](custom-instructions.md).
