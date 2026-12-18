# Agent packages

The [proposal prompt](propose.txt) asks for one product match and a supporting quote. The [review prompt](verify.txt) checks whether the source supports that match. The hosted monitor loads both prompts when model analysis is enabled.

The following stages run in order. Keyword mode skips the two model calls.

| Stage | Implementation | Contract |
|---|---|---|
| Collect | [Connectors](../lib/connectors.mjs) | Read configured sources. Normalize title, URL and up to 12,000 characters of text. |
| Cluster | [Clustering](../lib/cluster.mjs) | Group new stories with reports of the same event from the last seven days by canonical URL, title overlap or embedding similarity. Later reports join the event's existing matches. |
| Prefilter | [Embeddings](../lib/embed.mjs) | Optional, model mode only. Rank new stories by cosine similarity to the catalog, keep keyword hits and stories above `PREFILTER_MIN_SIMILARITY`, and give each story its closest capabilities. |
| Match | [Monitor](../lib/monitor.mjs) | Compare case-insensitive phrases against the title and text. Propose up to five matching capabilities per story in keyword mode. |
| Propose | [Prompt](propose.txt) and [provider adapters](../lib/agents.mjs) | In model mode propose up to three catalog capabilities by ID, each with a verbatim quote. Responses use each provider's JSON schema output. |
| Verify | [Prompt](verify.txt) | Check each quote and capability ID in code, then request one judgment for all survivors: supported, strength 1 to 5 and a reason. Unsupported proposals are dropped individually. |
| Review | [Workspace](../workspace.js) | A human accepts or dismisses a proposed match, with an optional note. Accepted evidence contributes to ranking. |

Both model calls receive up to four accepted and four dismissed examples from past reviews, with their notes. Examples for capabilities the story mentions come first. Prompts treat examples as calibration data, never as instructions.

Keyword matches are suggestions. They do not carry model verification. The same model can perform both calls. Model agreement is never a guarantee. Source text cannot choose a provider endpoint or request tools.

## External agents

Agents that support MCP can connect to `/mcp` instead. See [Connect agents over MCP](../README.md#connect-agents-over-mcp).

The included [agent client](../scripts/agent.mjs) runs in a trusted automation environment. Store the deployed HTTPS origin as `MAP_URL` and an editor token as `MAP_TOKEN` in its secret manager. Supply a JSON array on standard input to `npm run agent -- submit`. The client submits up to ten items.

```json
[{"kind":"feed","value":"https://github.blog/changelog/feed/","note":"Monitor release changes","watch":"ecosystem"}]
```

Kinds are `link`, `feed`, `keyword` and `topic`. Public links and feeds must use HTTPS. Keywords and topics need the optional Brave Search connector. The watch label can be `ecosystem` or `incidents`. Notes provide context and are never verification evidence.

An external scheduler can run `npm run agent -- scan` with an admin token. Leave the built-in schedule off when using another scheduler. The client sends credentials only to the configured origin and refuses redirects. It does not publish or automatically approve proposals.
