# Agent packages

The [proposal prompt](propose.txt) asks for one product match and a supporting quote. The [review prompt](verify.txt) checks whether the source supports that match. The hosted monitor loads both prompts when model analysis is enabled.

The following stages run in order. Keyword mode skips the two model calls.

| Stage | Implementation | Contract |
|---|---|---|
| Collect | [Connectors](../lib/connectors.mjs) | Read configured sources. Normalize title, URL and up to 12,000 characters of text. |
| Match | [Monitor](../lib/monitor.mjs) | Compare case-insensitive phrases against the title and text. Propose up to five matching capabilities per story in keyword mode. |
| Propose | [Prompt](propose.txt) and [provider adapters](../lib/agents.mjs) | In model mode propose one catalog capability with a verbatim quote. |
| Verify | [Prompt](verify.txt) | Check the quote in code and request a second judgment. Omit unsupported links and unknown catalog entries. |
| Review | [Workspace](../workspace.js) | A human accepts or dismisses a proposed match. Accepted evidence contributes to ranking. |

Keyword matches are suggestions. They do not carry model verification. The same model can perform both calls. Model agreement is never a guarantee. Source text cannot choose a provider endpoint or request tools.

## External agents

The included [agent client](../scripts/agent.mjs) runs in a trusted automation environment. Store the deployed HTTPS origin as `MAP_URL` and an editor token as `MAP_TOKEN` in its secret manager. Supply a JSON array on standard input to `npm run agent -- submit`. The client submits up to ten items.

```json
[{"kind":"feed","value":"https://github.blog/changelog/feed/","note":"Monitor release changes","watch":"ecosystem"}]
```

Kinds are `link`, `feed`, `keyword` and `topic`. Public links and feeds must use HTTPS. Keywords and topics need the optional Brave Search connector. The watch label can be `ecosystem` or `incidents`. Notes provide context and are never verification evidence.

An external scheduler can run `npm run agent -- scan` with an admin token. Leave the built-in schedule off when using another scheduler. The client sends credentials only to the configured origin and refuses redirects. It does not publish or automatically approve proposals.
