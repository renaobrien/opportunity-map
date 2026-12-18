# First-deploy smoke test

Every external call is covered by tests against simulated APIs only. Run this once on a real deployment, with real keys, before relying on the service. Each step lists what to do and what you should see. Note anything that differs.

Sign in with `ADMIN_TOKEN` unless a step says otherwise. Check Workspace → News inbox & activity after each step for errors.

## 1. Sources

| Step | Expect |
|---|---|
| Product catalog: add one capability with two or three phrases from a current GitHub changelog post | Saved |
| Sources & tickets → RSS or Atom: `https://github.blog/changelog/feed/` → Test and save | "Read N items" with N > 0 |
| Run a scan | "N items read · M new matches" with M ≥ 1 |
| Review matches: accept one with a note, dismiss one with `d` | Queue updates in place |

## 2. Models

| Step | Expect |
|---|---|
| Models and schedule → OpenAI (or Anthropic): Test and save | "Model responded." |
| Set proposer and reviewer to that model, save, run a scan | Matches show "Strength N/5" |
| Anthropic only: run a second scan within five minutes, then check the usage page in the Claude Console | Cache reads appear once the catalog passes about 1,024 tokens |
| Optional: connect OpenAI or Voyage embeddings, set the semantic prefilter, run a scan | Activity shows "Prefilter kept X of Y" |
| Overview → Ask the map: "What are customers asking for?" | An answer with numbered citations and a sources list |
| Workspace → Weekly digest → Generate | A headline and cited highlights |
| Workspace → Suggestions → Find suggestions | A count; no errors in activity |
| Workspace → Evaluate prompts → Run (needs four or more reviewed matches) | Precision and recall with baselines |

## 3. Ticket systems

Do this for each system you plan to use. Use a test project or team.

| Step | Expect |
|---|---|
| Sources & tickets → Linear / Jira / Asana / GitHub: Test and save | "Read N items" |
| Opportunities → open an accepted match → Create in … | A link such as `ENG-12` or `OPS-7` on the card |
| Open the link | The issue has the title, quote, source link and review note |
| Click Create again from another browser tab | No second issue is created |
| Optional: Other ticket system (webhook) with a Zapier, Make or n8n hook | Test payload arrives with `type: "test"`; a created issue arrives with `type: "opportunity"` |
| Turn off "Scan new issues as news" on one system, run a scan | No items from that system in the inbox |

Jira specifics: the API token belongs to the account email you enter, and that account needs Create issues in the project. If your project has no `Task` type, set `JIRA_ISSUE_TYPE`.

## 4. Agents over MCP

| Step | Expect |
|---|---|
| `claude mcp add --transport http opportunity-map https://<your-host>/mcp --header "Authorization: Bearer <VIEWER_TOKEN>"` | Connects |
| Ask Claude: "Use opportunity-map to list the top capabilities this month" | Calls `top_capabilities` |
| Ask Claude to review a match using the viewer token | Refused (viewer); works with `EDITOR_TOKEN` |

## 5. Roles

| Step | Expect |
|---|---|
| Sign in with `VIEWER_TOKEN` | Map and Ask the map work; no Workspace actions, no Create buttons |
| Sign in with `EDITOR_TOKEN` | Can review and create issues; cannot change settings |

## 6. Schedule

| Step | Expect |
|---|---|
| Enable daily scans for the next UTC hour | One scan runs after that hour; activity shows it |
| Set the digest day to today and wait for the scan hour | One digest is generated, and delivered if a webhook is set |
