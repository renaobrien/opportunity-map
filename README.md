# Opportunity Map

See which product capabilities come up in the news. Connect a product catalog to news feeds, announcements and team sources. Review the evidence for each match, then explore accepted opportunities by product, availability and date.

[Explore the interactive demo](https://renaobrien.github.io/opportunity-map/) · [Setup guide](#your-first-scan) · [Connector access](#connector-access) · [Agent packages](agents/README.md)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Frenaobrien%2Fopportunity-map)

**Hosting costs apply if you confirm deployment.** The blueprint requests an always-on Render web service and managed PostgreSQL. Review the plans in Render first. The public demo runs without an account, credentials or database. No deployed instance shares a database with this repository.

## Your first scan

1. **Try the demo.** Choose Explore demo, then select a ranked capability to see its mentions. Open Opportunities to search, filter and export. Choose Exit demo or close the tab to discard all sample data and changes. There is nothing to delete in a real workspace.
2. **Deploy.** Use the button above, review the blueprint and open your new HTTPS service once its health check passes. Render creates the schema and generates the secrets. In the web service's Environment panel, reveal `ADMIN_TOKEN` and enter it on the deployed sign-in screen. Keep it in your password manager. Never enter provider keys in GitHub.
3. **Brand the workspace.** In Workspace → Branding, set your organization and accent color. To change the default title, logo or repository link for all new deployments, fork the repository and edit [config.js](config.js). Use a data URI for a custom logo. Point the deploy button at your fork.
4. **Describe a capability.** In Product catalog add your product, a capability, its availability and specific comma-separated phrases. For a first test, open [GitHub's changelog](https://github.blog/changelog/), pick a phrase from a current story and include it in your terms. Keyword matching ignores case and uses literal phrases. You can remove the test capability later.
5. **Connect news.** Under Sources & tickets choose RSS or Atom. Enter `https://github.blog/changelog/feed/` and choose Test and save. This reads a sample and saves the settings only on success. By default, no sources are connected.
6. **Run a scan.** Open Workspace → Run a scan. Check News inbox & activity for collected headlines, failures and counts. Review matches shows proposed product links and supporting text. Accept a match to include it in the map or dismiss it to leave it out. Catalog phrases are highlighted in the quote and in a source excerpt. Use the keyboard to move fast: `j`/`k` move, `a` accepts, `d` dismisses, `x` selects, `n` writes a note, `e` opens the excerpt, `o` opens the source. Select several matches to accept or dismiss them together with one note. Choose View map. No matches? Check the latest headlines and adjust your catalog terms.
7. **Automate.** Under Models and schedule, select the UTC hour and enable daily scans. The service checks every minute and claims one scheduled run per UTC date. An always-on web service is required. You can run an extra scan manually. The schedule starts disabled.

The priority map counts accepted mentions across available dates. Switch the ranking to momentum to sort by change over the last 7 days against the 7 days before. Each row shows an eight-week sparkline and that change, and opening a capability shows its weekly chart. Worth a look leads with up to three rising capabilities. Day, Week and Year filter opportunities ending on the selected day. The source list is for that day. Headlines and quoted text can be incomplete. Follow the evidence link before making a product decision.

## Connector access

Each connector can have up to five setups, such as several GitHub repositories, Slack channels or Jira projects: open a connected connector and choose Add another. Models have one setup each. Use Save a signal in Opportunities to add more public pages, feeds or search terms. The scanner reads up to 25 saved signals per run; set `SIGNAL_LIMIT` (1 to 100) to change it. It never posts to connected accounts; ticket systems are written to only when someone creates an issue from a match.

| Connector    | What to grant or supply                                                                                                                                                     | What is read per scan                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| RSS / Atom   | Direct public HTTPS feed                                                                                                                                                    | Up to ten items                                                          |
| Web page     | Public HTTPS article URL                                                                                                                                                    | One page, without executing scripts                                      |
| GitHub       | Owner/repository. For private repos use a fine-grained token limited to the repository, with read access to Contents and Issues                                             | Five recent releases and up to five open issues, excluding pull requests |
| Slack        | Channel ID and bot token with [history scope](https://docs.slack.dev/reference/methods/conversations.history/). Invite the app to that channel                              | Up to ten recent messages, excluding bot messages                        |
| Google Drive | Google Doc ID and [Drive read-only OAuth access](https://developers.google.com/workspace/drive/api/guides/manage-downloads). Share the document with the authorized account | One Google Doc exported as text                                          |
| Notion       | Integration token with Read content. Connect the integration to the selected page                                                                                           | Text from the first 100 top-level blocks                                 |
| Brave Search | Optional [search API key](https://api-dashboard.search.brave.com/app/documentation/web-search/get-started) and query                                                        | Five web result snippets per query                                       |
| Linear       | Team key and a [personal API key](https://linear.app/docs/api-and-webhooks)                                                                                                 | The team's 20 most recently updated issues                               |
| Jira Cloud   | Site (`acme.atlassian.net`), project key, account email and [API token](https://id.atlassian.com/manage-profile/security/api-tokens)                                        | The project's 20 most recently updated issues                            |
| Asana        | Numeric project ID and a personal access token                                                                                                                              | Up to 20 open tasks                                                      |

An expired Google access token needs replacement. For unattended access, configure `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET` and `DRIVE_REFRESH_TOKEN` in Render. A complete refresh configuration takes precedence over the access token. For a 403, verify both the scopes and the specific channel, page, document or repository grant. For a 429, check provider quotas. To remove a credential, disconnect the connector and remove any matching environment secret. Historical content remains in PostgreSQL.

## Ticket systems

GitHub, Linear, Jira and Asana work in both directions. As sources, their recent issues are scanned like news, so customer requests filed by support or sales become evidence. Turn off "Scan new issues as news" on a connector to use it only as a destination. As destinations, an editor opens an accepted opportunity on the map and chooses Create in Linear (or Jira, Asana, GitHub). The issue's title is the capability and opportunity. Its body carries the problem, audience, quote, source link, other reports, review note and why it matched. Each match gets at most one issue per system, and the map links to it.

For any other tool (ClickUp, Shortcut, Monday, ServiceNow and so on), connect Other ticket system (webhook) with an HTTPS URL from Zapier, Make, n8n or the tool's own inbound webhook. Each issue you create is posted there as JSON with `type`, `title`, `body` and the `match`. Testing sends a payload with `type: "test"`.

Writing needs: a GitHub token with Issues read and write on the repository, a Linear key that can create issues in the team, a Jira token whose account can create issues in the project (issue type `Task` unless you set `JIRA_ISSUE_TYPE`), and an Asana token with access to the project. Agents can create issues with the `create_ticket` MCP tool.

## Models and agents

Keyword matching works without a key. To enable analysis, open Models and schedule, connect [OpenAI](https://developers.openai.com/api/docs/quickstart), [Anthropic](https://platform.claude.com/docs/en/api/messages/create) or a hosted [Ollama](https://docs.ollama.com/api/chat) endpoint. Supply an exact model ID available to your account. Set `OLLAMA_URL` on the host to use a trusted HTTPS Ollama endpoint. The app never looks for a model on a user's computer.

Each story can produce up to three proposals, each tied to a catalog capability with a verbatim quote. The reviewer rates each one from 1 to 5, and the review queue sorts by that score. Review notes and recent accept and dismiss decisions are sent to both models as examples, so later scans learn what your team finds useful.

**Semantic prefilter.** Keyword terms miss synonyms, and the per-scan model cap means early stories crowd out better ones. With the prefilter on, each scan embeds new stories and capabilities, ranks stories by their closest capability and spends model calls on the highest-ranked ones first. Stories with a literal keyword hit always pass. Each story is sent only its 8 closest capabilities plus any keyword hits, which keeps prompts small for large catalogs. Choose the embedding provider under Models and schedule: OpenAI (`text-embedding-3-small` by default, `OPENAI_EMBEDDING_MODEL` to change), hosted Ollama (`nomic-embed-text` by default, `OLLAMA_EMBEDDING_MODEL` to change) or [Voyage AI](https://docs.voyageai.com/docs/embeddings). Anthropic offers no embeddings API, so Anthropic-only workspaces should connect Voyage for this. Vectors are cached in PostgreSQL, so unchanged stories and capabilities are embedded once. Tune with `PREFILTER_TOP_K` (default 8) and `PREFILTER_MIN_SIMILARITY` (default 0.25; stories below it and without a keyword hit are skipped). Similarity scales differ by model, so check the "Prefilter kept" line in News inbox & activity after the first scans. With the prefilter on, raising `MAX_MODEL_STORIES` is usually worthwhile.

**Story clustering.** Each scan groups reports of the same event: the same article URL (ignoring tracking parameters), closely overlapping titles (`CLUSTER_TITLE_OVERLAP`, default 0.6) or, when the prefilter is on, near-identical meaning (`CLUSTER_SIMILARITY`, default 0.9). Stories are compared with the last seven days of collected news. A later report of an event that already has a match is added to that match as "Also reported by" instead of creating a new match, and in model mode it costs no model calls. Rankings count each event once per capability. Review shows the extra sources under each match.

Test and save sends a small model request. Choose the proposer and reviewer, then save the settings. You can use different providers or call the same model twice. **Both providers, and the embedding provider if the prefilter is on, receive source excerpts and product information.** Connect only content you are authorized to process with them. Model calls can incur charges. Each scan attempts up to five new stories by default, with up to two calls per story. Set `MAX_MODEL_STORIES` on the host to adjust the cap.

**Prompt caching.** The catalog and system prompts are sent ahead of each story so providers can reuse them from their prompt cache. Anthropic requests mark them with cache breakpoints; OpenAI and Ollama reuse the shared prefix automatically. Savings are largest with a big catalog and the prefilter off. Prompts under about 1,024 tokens are not cached.

## Ask the map

The overview has an Ask the map box for any signed-in role. Ask about accepted evidence, such as "Which buyers want temporary access, and why?". The service picks up to 25 relevant accepted matches, by meaning when the semantic prefilter is on and by matching words otherwise, one per event. The proposer model answers only from those matches and from computed counts, and each point must cite matches. Citations that were not supplied are dropped, and an answer that claims support but cites nothing valid is withheld. The cited matches are listed with their quotes and source links. With keyword matching only, the most relevant matches are listed without a written answer. Each question is one model call. Each role can ask 30 questions per hour; set `ASK_LIMIT_PER_HOUR` to change it. Agents can ask through the `ask_map` MCP tool.

## Suggestions

Workspace → Suggestions turns your reviews into catalog and source edits for an admin to approve:

- **Phrases to remove.** A phrase behind at least three dismissed keyword matches and few accepted ones. Needs no model.
- **Phrases to add.** With a proposer model selected, accepted stories the current phrases missed are sent to the model, which suggests up to five phrases per capability. Each phrase must appear word for word in that evidence and must not appear in more dismissed stories than accepted ones.
- **New capabilities.** With a proposer model selected, recent stories that matched nothing (one per event, last 30 days, up to 40) are checked for recurring needs. Each suggestion must cite at least two separate events, and its phrases must appear in those stories.
- **Feeds to add.** A site behind at least two accepted events that no saved feed covers. The service checks the site's homepage for an advertised RSS or Atom feed, then common feed paths, and suggests a feed only if it parses. Up to five sites are checked per run. Platforms such as GitHub, Slack and social networks are skipped. Needs no model.
- **Searches to add.** With a proposer model and Brave Search connected, capabilities with at least two accepted matches are sent to the model with their evidence, which suggests up to three search queries. Each query must be two to six words, new, and share a word with the capability or its evidence.
- **Signals to remove.** A saved signal that collected at least 15 stories in the last 30 days with no accepted match, or a keyword signal that cannot run because no search provider is connected. Needs no model.

Approving a feed or search saves it as a signal, which scans read alongside connected sources. Scans read up to 25 saved signals by default, so remove one first if the list is full. Choose Find suggestions at any time. They also run once a week after a scheduled scan. Approving edits the catalog; rejected suggestions are never shown again. Agents can read pending suggestions through the `list_catalog_suggestions` MCP tool.

## Weekly digest

Workspace → Weekly digest summarizes the past seven days: accepted events and total reports, top and rising capabilities against the prior week, demand for capabilities on the roadmap or not yet built, the strongest evidence and the highest-scored matches awaiting review. Every number is computed from the workspace. When a proposer model is selected, it also writes a headline, a short summary and up to five highlights. Each highlight must cite matches from the supplied evidence; highlights without a valid citation are dropped, and links and formatting are stripped from the model's text.

Everyone can read the latest digest in the workspace or through the `get_digest` MCP tool. Admins choose the weekday (UTC) and can generate one at any time. The digest runs after the daily scan hour on that day, whether or not daily scans are enabled. Optionally add a webhook URL to deliver it: Slack incoming webhooks and Discord webhooks are formatted for those apps, and any other HTTPS endpoint receives the text plus the structured digest as JSON. The URL is encrypted with the other settings and only its host is shown. Delivery sends source excerpts to that destination, and private network addresses are refused.

## Evaluate prompts

Workspace → Evaluate prompts scores the proposer and reviewer against your team's accept and dismiss decisions, with keyword and always-match baselines. Run it after changing a prompt or model. Each run uses up to two model calls per story per run. See [Evaluating prompts](agents/README.md#evaluating-prompts) for the method and the local `npm run eval` script for testing prompt edits before deploying.

## Connect agents over MCP

The deployed service exposes a [Model Context Protocol](https://modelcontextprotocol.io) endpoint at `/mcp`. Agents authenticate with a role token as a bearer token. Viewers can list capabilities, rank them by recent mentions, search opportunities, read evidence, read the weekly digest and ask questions about accepted evidence. Editors can also review matches, submit signals and create issues in connected ticket systems. Admins can also start scans. Browser requests and session cookies are refused on this route.

Claude Code:

```bash
claude mcp add --transport http opportunity-map https://your-service.onrender.com/mcp --header "Authorization: Bearer $MAP_TOKEN"
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.opportunity-map]
url = "https://your-service.onrender.com/mcp"
bearer_token_env_var = "MAP_TOKEN"
```

Give an agent the lowest role it needs. Use a viewer token for research and reporting.

## Access and storage

Each deployment hosts one organization. Admins configure the workspace and run scans. Editors can submit signals, vote and review matches. Viewers can read the workspace and export visible data. Use the generated `EDITOR_TOKEN` and `VIEWER_TOKEN` for those roles. Tokens are shared per role, so votes and review logs are role-level. This edition does not provide individual accounts or SSO. Rotate a role's token on the host to revoke its sessions.

PostgreSQL stores the catalog, collected text, proposed matches, votes, signals and run history. Connector settings are encrypted with AES-256-GCM under `APP_SECRET`. Keep this secret with your protected database backup. Replacing it without migrating the settings makes them unreadable. Do not put private content in this public repository. Browser sessions use secure, HTTP-only cookies with an eight-hour lifetime. The API exposes up to 500 recent active matches and 100 recent inbox items. No automatic retention policy deletes historical records.

## Repository guide

| Folder              | Contents                                                           |
| ------------------- | ------------------------------------------------------------------ |
| [agents](agents/)   | Proposal and review prompts, plus instructions for external agents |
| [docs](docs/)       | The standalone demo served by GitHub Pages                         |
| [lib](lib/)         | News connectors, model providers, matching and scheduled scans     |
| [scripts](scripts/) | The demo and snapshot builder and the agent command-line client    |
| [tests](tests/)     | Database, access control, connector and model tests                |

The browser code lives at the root: `map-labels.js` (display labels), `map-parts.js` (stateless rendering helpers), `map.js` (views and filters) and `workspace.js` (sign-in, settings and review). `index.html` loads them in that order.

## Development and updates

Node 24.10 or later. Run `npm ci`, `npm test` and `npm run build`. Tests run with an isolated PostgreSQL engine and simulated provider responses. The build produces the standalone demo at `dist/opportunity-map.html`. Copy that file to `docs/index.html` when updating the Pages demo. The hosted service reads the editable HTML, JS and CSS directly.

The optional snapshot packager accepts a trusted map export with a catalog and days via `node scripts/build.mjs path/to/export.html`. This produces a read-only HTML file under ignored `dist/`. Keep that file private. Never place snapshots in `docs/`.

The [Render blueprint](render.yaml) uses manual updates. Review changes and deploy from the Render dashboard. See [Render's Blueprint reference](https://render.com/docs/blueprint-spec) for plan and database settings.
