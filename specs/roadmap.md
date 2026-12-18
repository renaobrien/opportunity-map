# Opportunity Map roadmap spec

Status: Phases 1 to 3 shipped. Phase 2 cost controls cover prompt caching; batch APIs were skipped. Phase 3 named reviewers are deferred, and the `map.js` split moved the stateless code only.

## Goals

- Raise match quality without raising review effort.
- Let agents (Claude, Codex, Cowork, internal bots) read and act on the map directly.
- Make the review queue the fastest path from news to a product decision.

## Non-goals

- Individual accounts or SSO in Phase 1. Role tokens stay.
- Posting to connected sources. Connectors stay read-only.
- Automatic acceptance. A person still accepts every match.

## Phase 1

### 1.1 Learn from reviews

**Problem.** Accept and dismiss decisions never reach the models, so the same weak matches return every scan.

**Behavior**

- Reviewers can add an optional note when they accept or dismiss ("competitor, not a customer need", "strong buyer signal").
- Each review stores the time it happened (`matches.reviewed`).
- In model mode, every proposal and review call receives up to 4 accepted and 4 dismissed examples. Examples for capabilities the story already mentions come first, then the most recently reviewed.
- Each example carries capability ID, product, capability, application, a quote of up to 300 characters, the verdict and the note.
- Prompts treat examples as calibration data from past human decisions, never as instructions.

**Acceptance**

- A dismissed match with a note appears in the next model call's input.
- Keyword mode is unchanged.
- The review API rejects notes over 300 characters.

### 1.2 Several matches per story, with strength scores

**Problem.** The proposer returns one opportunity per story and the reviewer answers only yes or no. Stories that touch several capabilities lose matches, and the queue has no order.

**Behavior**

- The proposer returns up to 3 opportunities, each tied to a catalog `capability_id` instead of free-text product and capability names.
- Code checks each opportunity on its own: required fields present, quote found verbatim in the source, capability ID in the catalog, no duplicate capability. Invalid ones are dropped. The others continue.
- One reviewer call judges all surviving opportunities and returns `supported`, `strength` (1 to 5) and `reason` for each.
- Supported opportunities are stored with `score` = strength. Keyword matches store `score` = number of matched terms, capped at 5, with `scoreSource` = `keywords`.
- The review queue sorts by score, highest first, and shows the score.

**Structured outputs**

- OpenAI: Responses API `text.format` with `json_schema` and `strict: true`.
- Anthropic: Messages API `output_config.format` with `json_schema`.
- Ollama: JSON schema in `format`.
- The existing JSON parser stays as a fallback.
- Anthropic `max_tokens` rises from 1,200 to 8,000 so adaptive thinking on current models cannot truncate the JSON.

**Acceptance**

- A story with two supported capabilities creates two pending matches.
- One invented quote drops only that opportunity.
- A story with no supported opportunity creates no matches and logs the reason.

### 1.3 MCP server

**Problem.** Agents can only submit signals and start scans through `scripts/agent.mjs`. They cannot read the map.

**Behavior**

- `POST /mcp` serves the Model Context Protocol (Streamable HTTP transport, JSON responses, stateless).
- Authentication uses the existing role tokens as `Authorization: Bearer`. Session cookies are ignored on this route. Requests with a browser `Origin` header are refused.
- `tools/list` returns only the tools the caller's role can use.

| Tool                   | Role   | Purpose                                                                       |
| ---------------------- | ------ | ----------------------------------------------------------------------------- |
| `list_capabilities`    | viewer | Catalog with accepted and pending counts                                      |
| `top_capabilities`     | viewer | Accepted mentions in the last N days, with the previous period for comparison |
| `search_opportunities` | viewer | Filter by text, product, capability, review status and date                   |
| `get_evidence`         | viewer | Full match, quote, reviewer reason, note and a source excerpt                 |
| `review_match`         | editor | Accept or dismiss with an optional note                                       |
| `submit_signal`        | editor | Save a link, feed, keyword or topic                                           |
| `run_scan`             | admin  | Start a scan                                                                  |

- Tool results label source text as untrusted third-party content.

**Acceptance**

- `initialize`, `tools/list` and `tools/call` work with a viewer token.
- A viewer calling `review_match` gets a tool error, and the match is unchanged.
- No token returns 401.

## Phase 2: agents and AI

- **Semantic prefilter (shipped).** OpenAI, Ollama or Voyage embeddings rank new stories by their closest capability. Keyword hits and stories above `PREFILTER_MIN_SIMILARITY` (default 0.25) pass, highest first, until `MAX_MODEL_STORIES`. Each story gets its `PREFILTER_TOP_K` (default 8) closest capabilities plus keyword hits. Vectors are cached in a `vectors` table keyed by provider, model, kind and text. Embedding failures fall back to arrival order and are logged. Matches store `similarity`.
- **Cost controls** (shipped, caching only). Every Anthropic request marks the system prompt as a cache breakpoint, and the proposer sends the catalog as its own cached block ahead of the story. OpenAI and Ollama get the catalog at the start of the input, so their automatic prefix caching can reuse it. Caching pays off when the catalog is large and the semantic prefilter is off; prefixes under about 1,024 tokens are not cached and cost nothing extra. Batch APIs were skipped: a scan handles about five stories, so the 50% discount is cents, and results could take up to 24 hours instead of arriving in the scan.
- **Story clustering (shipped).** New stories join a cluster from the last seven days on canonical URL, title overlap (`CLUSTER_TITLE_OVERLAP`, 0.6) or embedding similarity (`CLUSTER_SIMILARITY`, 0.9, prefilter on only). Clusters never change once assigned. A report whose cluster already has a match for the same capability is appended to that match's `also` list. In model mode, one story per cluster reaches the models and the rest attach after it. The map and `top_capabilities` count each event once per capability; `top_capabilities` also returns total `reports`. Existing data is backfilled with one cluster per story.
- **Weekly digest agent (shipped).** Code computes counts, top, rising and not-yet-built capabilities, the strongest evidence and top pending matches for the past seven days. The proposer model, if any, writes a headline, summary and up to five highlights under a JSON schema; highlights must cite supplied match IDs or are dropped, and links and markdown are stripped. Digests are stored per week-ending date, shown in the workspace to every role, exposed through `get_digest` over MCP, and optionally posted to a Slack, Discord or generic HTTPS webhook pinned to a public IP. The scheduler runs it once on the chosen UTC weekday after the scan hour.
- **Catalog suggestions (shipped).** Three types, each stored once and decided by an admin: remove a phrase (at least three dismissed keyword matches and accepted no more than a quarter of dismissed; no model), add a phrase (model reads accepted matches the phrases missed; the phrase must appear verbatim in that evidence and not more often in dismissed evidence), and add a capability (model reads up to 40 unmatched recent events; each suggestion needs two distinct events and phrases found in them). Matches now store their keyword hits. Runs on demand and weekly after a scheduled scan. `list_catalog_suggestions` exposes pending items over MCP.
- **Source discovery (shipped).** Three more suggestion types in the same queue. Add a feed (no model): hosts behind at least two accepted events, excluding platforms and hosts already covered by a feed; the homepage `<link rel="alternate">` and common paths are probed through the public-only fetcher and the feed must parse; up to five hosts per run. Add a search (model plus Brave Search): capabilities with two or more accepted matches; queries of two to six words, new, sharing a word with the capability or its evidence; up to three per run. Remove a signal (no model): 15 or more stories in 30 days with no accepted match, or a keyword signal with no search provider. Stories now record the saved signal that collected them. Approving adds or deletes the saved signal; adding refuses duplicates and a full list of ten.
- **Prompt evals (shipped).** Cases are reviewed stories labeled per capability by the team's decisions. A balanced, fixed-order sample (4 to 50 stories, 1 to 3 runs) runs through the production `propose` with examples that exclude the story and its cluster. Reports precision, recall, specificity, run-to-run spread, keyword and always-match baselines, and errors separately. Runs store a prompt and model fingerprint and per-pair rows; the admin panel lists runs and disagreements. `npm run eval` runs the same cases locally against unpublished prompt edits.

## Phase 3: UI and platform

- **Review queue speed (shipped).** Keys while the queue is open: j/k or arrows move, a accept, d dismiss, x select, n note, e source excerpt, o open source; ignored while typing, Escape leaves a field. Decisions update the queue in place and keep the position, without reloading the workspace. Bulk accept or dismiss with one shared note through `/api/review` `ids` (1 to 100, all must exist before anything changes, one activity entry). Catalog phrases and stored hits are highlighted in the quote and in a 700-character source excerpt centered on the first matched phrase, sent only for pending matches.
- **Velocity view (shipped).** Computed in the map from each capability's mention dates, one per event: weekly counts for the eight weeks ending today (live workspace) or the snapshot's as-of date. Momentum is the last 7 days minus the prior 7, ties broken by this week's count then total. The priority map can rank by mentions or momentum and shows a sparkline and the change per row; the capability drawer shows the eight-week chart and mentions newest first. "Worth a look" leads with up to three rising capabilities, then today's opportunities fill the rest. The demo spreads its sample dates over three weeks.
- **Ticket systems (shipped, added on request).** GitHub, Linear (GraphQL), Jira Cloud (REST v3, `search/jql`, ADF bodies) and Asana as both sources and destinations, plus a generic webhook for any other tool. One configuration per system serves both directions; a `SCAN` flag turns scanning off. Issues are created only from accepted matches, by editors, at most once per system per match (repeats return the stored issue). The match stores `tickets` [{system, key, url, created}], shown on the map card, in MCP results and through `create_ticket`. Jira sites must be `*.atlassian.net`; webhook URLs are treated as secrets and posted to through the public-IP-pinned client.
- **Ask the map (shipped).** `POST /api/ask` for every role and the `ask_map` MCP tool. Retrieval over accepted matches, one per event and capability: embedding similarity (the prefilter's embedder and vector cache) plus the top five word hits, or IDF-weighted word overlap with a recency fallback; up to 25 matches. Facts give 30-day and all-time counts per capability. The proposer answers under a JSON schema with `enough_evidence`, `answer` and up to six `points` citing match IDs; unknown IDs are dropped, links and markdown stripped, and a supported answer without valid citations is withheld. Without a model, the top matches are returned. Questions are not stored; the activity log records that someone asked.
- **Named reviewers (deferred).** Named editor tokens so votes and review notes have an author. Not needed while one or two people review.
- **Multiple configurations per connector (shipped)** and a higher saved-signal limit. Up to five setups per non-model service, stored as `github`, `github:2` … `github:5` so existing data is unchanged. Scans read every setup; ticket targets and `create_ticket` accept a setup key and are labeled by repo, team or project when a service has several. `/api/connect` takes `add: true` to create the next setup. Saved signals per scan default to 25 (`SIGNAL_LIMIT`, 1 to 100).
- **Split `map.js`** (shipped, partly). Label tables moved to `map-labels.js` and stateless rendering helpers (text cleanup, bar charts, sparklines, tiles, receipts, the Ask answer) to `map-parts.js`, taking `map.js` from 4,250 to about 3,530 lines. The views and filters stay in `map.js` because they share mutable state (filters, team votes, caches); moving them means passing that state explicitly, which is worth doing only with browser tests in place. A before-and-after comparison of every demo page and drawer showed identical output.
