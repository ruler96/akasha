# client

The protocol client shared by the akasha command line and the recall evaluation: the MCP protocol calls, the OAuth token exchange, the bounded provider fetch, the rate-limit retry and the export record schema. It imports no CLI code, and its platform I/O reaches it through injected fetchers and pauses.
