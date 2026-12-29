# Refd for Claude Code

A plugin that connects Claude Code to your Refd board through the MCP server, plus a skill that tells Claude how to work the board.

1. In Refd, open Settings, then AI assistants, and make a token. Pick Read only or Read and change.
2. Set two environment variables where you run Claude Code:

   ```sh
   export REFD_TOKEN=lkm_...
   export REFD_URL=https://your-refd.example.com   # leave out for the hosted version
   ```

3. Add the plugin from a clone of this repo:

   ```sh
   claude plugin marketplace add ./integrations/claude
   claude plugin install refd@refd
   ```

Without the plugin, you can add just the server:

```sh
claude mcp add --transport http refd "$REFD_URL/api/mcp" --header "Authorization: Bearer $REFD_TOKEN"
```

See [docs/mcp.md](../../docs/mcp.md) for the tools and for other assistants.
