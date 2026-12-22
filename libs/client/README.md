# client

The protocol client shared by the akasha command line and the recall evaluation: the MCP protocol calls, the OAuth token exchange, the bounded provider fetch, the rate-limit retry and the export record schema. It runs on any runtime with fetch (Node and Cloudflare Workers are both tested): fetch, the pause, the clock and the randomness are injected by the caller, and it imports no Node or Cloudflare module.
