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

## Evaluating prompts

Workspace → Evaluate prompts measures the proposer and reviewer against your team's review decisions. Each reviewed story is a case. For every capability the team reviewed on that story, an accepted match should be proposed and a dismissed one should not. Cases run through the same [`propose`](../lib/agents.mjs) function as scans, with the full catalog and examples chosen the same way, except that decisions about the story under test and its cluster are excluded so the answer never leaks. The sample is balanced between stories with an accepted label and stories with only dismissed labels, in a fixed order, so repeated runs use the same cases.

Each run reports precision, recall and specificity, the spread across runs when you choose more than one, and two baselines on the same pairs: keyword matching, and always matching (whose precision is the share of accepted pairs). Keyword baselines favor recall because many reviewed pairs were found by keyword scans. Requests that fail (rate limits, timeouts, unusable output) are listed as not scored instead of counting as wrong answers. Runs record a fingerprint of both prompts and both model IDs, so results are comparable only when the fingerprint and story count match. The prefilter is not applied during evaluation.

Limits: labels come only from reviewed pairs, so a correct match for a capability nobody reviewed on that story is neither rewarded nor penalized. It is listed per row as `others`. Small samples move a lot; prefer 20 or more stories and two runs before acting on a difference of a few points.

To test prompt edits before deploying, edit `propose.txt` or `verify.txt` locally and run:

```bash
MAP_URL=https://your-service.onrender.com MAP_TOKEN=$ADMIN_TOKEN ANTHROPIC_API_KEY=... ANTHROPIC_MODEL=claude-opus-5-5 npm run eval -- --proposer anthropic --size 20 --reps 2
```

The script downloads labeled cases with an admin token, runs them locally with your local prompts and keys, prints the scores next to the last hosted run and both baselines, and writes per-case results to `eval-results/`. That folder is ignored by Git because it contains source text.
