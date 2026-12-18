// Ticket systems. Each can be read as a source of customer requests and receive accepted
// matches as new issues. The generic webhook covers any other tool (Zapier, Make, n8n, ...).
import { api, assert, postPublic, Problem } from "./connectors.mjs";

export const ticketSystems = ["github", "linear", "jira", "asana", "webhook"];
// Ticket systems that can also be scanned as sources. The webhook only receives.
export const ticketSources = ["github", "linear", "jira", "asana"];

export const validJiraSite = (s) =>
  /^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/i.test(String(s || ""));
export const validJiraProject = (s) =>
  /^[A-Z][A-Z0-9_]{0,19}$/.test(String(s || ""));
export const validAsanaProject = (s) => /^\d{1,30}$/.test(String(s || ""));
export const validLinearTeam = (s) =>
  /^[A-Za-z0-9]{1,10}$/.test(String(s || ""));

const linearAuth = (key) => ({
  Authorization: /^lin_api_/.test(key) ? key : "Bearer " + key,
  "Content-Type": "application/json",
});
const jiraAuth = (e) => ({
  Authorization:
    "Basic " +
    Buffer.from(e.JIRA_EMAIL + ":" + e.JIRA_API_TOKEN).toString("base64"),
  Accept: "application/json",
  "Content-Type": "application/json",
});
const asanaAuth = (t) => ({
  Authorization: "Bearer " + t,
  "Content-Type": "application/json",
});

export async function linearQuery(e, query, variables, call = api) {
  const r = await call(
    "https://api.linear.app/graphql",
    linearAuth(e.LINEAR_API_KEY),
    { query, variables },
  );
  assert(
    !r?.errors?.length,
    "Linear: " + (r?.errors?.[0]?.message || "request failed").slice(0, 200),
  );
  return r.data;
}

// Atlassian Document Format to plain text, and plain text with links back to ADF.
export function adfText(node) {
  if (!node || typeof node !== "object") return "";
  if (node.type === "text") return node.text || "";
  const inner = (node.content || []).map(adfText).join("");
  return [
    "paragraph",
    "heading",
    "listItem",
    "blockquote",
    "codeBlock",
  ].includes(node.type)
    ? inner + "\n"
    : inner;
}
export function adfDoc(text) {
  return {
    type: "doc",
    version: 1,
    content: String(text)
      .split("\n")
      .filter((l) => l.trim())
      .map((line) => ({
        type: "paragraph",
        content: line
          .split(/(https:\/\/\S+)/)
          .filter(Boolean)
          .map((part) =>
            /^https:\/\//.test(part)
              ? {
                  type: "text",
                  text: part,
                  marks: [{ type: "link", attrs: { href: part } }],
                }
              : { type: "text", text: part },
          ),
      })),
  };
}

// Reads recent issues as raw rows ({ title, text, url }); connectors.collect normalizes them.
export async function readTickets(id, e, call = api) {
  if (id === "linear") {
    assert(
      validLinearTeam(e.LINEAR_TEAM),
      "Use a Linear team key such as ENG.",
    );
    const d = await linearQuery(
      e,
      "query($key: String!) { issues(first: 20, orderBy: updatedAt, filter: { team: { key: { eq: $key } } }) { nodes { identifier title description url } } }",
      { key: e.LINEAR_TEAM.toUpperCase() },
      call,
    );
    return (d?.issues?.nodes || []).map((i) => ({
      title: i.title,
      text: i.description || i.title,
      url: i.url,
    }));
  }
  if (id === "jira") {
    assert(
      validJiraSite(e.JIRA_SITE),
      "Use your Jira Cloud site, such as acme.atlassian.net.",
    );
    assert(
      validJiraProject(e.JIRA_PROJECT),
      "Use a Jira project key such as OPS.",
    );
    const jql = 'project = "' + e.JIRA_PROJECT + '" ORDER BY updated DESC';
    const r = await call(
      "https://" +
        e.JIRA_SITE.toLowerCase() +
        "/rest/api/3/search/jql?maxResults=20&fields=summary,description&jql=" +
        encodeURIComponent(jql),
      jiraAuth(e),
    );
    return (r?.issues || []).map((i) => ({
      title: i.fields?.summary || i.key,
      text: adfText(i.fields?.description) || i.fields?.summary || i.key,
      url: "https://" + e.JIRA_SITE.toLowerCase() + "/browse/" + i.key,
    }));
  }
  if (id === "asana") {
    assert(
      validAsanaProject(e.ASANA_PROJECT),
      "Use the numeric Asana project ID from its URL.",
    );
    const r = await call(
      "https://app.asana.com/api/1.0/projects/" +
        e.ASANA_PROJECT +
        "/tasks?limit=20&completed_since=now&opt_fields=name,notes,permalink_url",
      asanaAuth(e.ASANA_TOKEN),
    );
    return (r?.data || []).map((t) => ({
      title: t.name,
      text: t.notes || t.name,
      url: t.permalink_url,
    }));
  }
  throw new Problem("Unsupported ticket source.");
}

// The issue written for an accepted match. Plain text with links, readable in every tool.
export function ticketContent(m) {
  const title = (
    m.capability +
    ": " +
    (m.application || m.problem || "")
  ).slice(0, 240);
  const lines = [
    "Opportunity for " + m.product + " / " + m.capability + ".",
    m.problem ? "Problem: " + m.problem : "",
    m.buyer ? "Audience: " + m.buyer : "",
    m.quote ? "Evidence: “" + m.quote + "”" : "",
    m.url ? "Source (" + (m.source || "link") + "): " + m.url : "",
    ...(m.also || []).map((a) =>
      a.url ? "Also reported by " + a.source + ": " + a.url : "",
    ),
    m.reviewNote ? "Review note: " + m.reviewNote : "",
    m.reason ? "Why it matched: " + m.reason : "",
    "Created by Opportunity Map.",
  ].filter(Boolean);
  return { title, body: lines.join("\n") };
}

// Creates one issue. Returns { key, url }.
export async function createTicket(id, e, m, call = api, post = postPublic) {
  const { title, body } = ticketContent(m);
  if (id === "github") {
    assert(
      e.GITHUB_TOKEN,
      "Add a GitHub token with Issues write access to create issues.",
    );
    assert(/^[\w.-]+\/[\w.-]+$/.test(e.GITHUB_REPO), "Use owner/repository.");
    const r = await call(
      "https://api.github.com/repos/" + e.GITHUB_REPO + "/issues",
      {
        Authorization: "Bearer " + e.GITHUB_TOKEN,
        Accept: "application/vnd.github+json",
      },
      { title, body },
    );
    return { key: "#" + r.number, url: r.html_url };
  }
  if (id === "linear") {
    assert(
      validLinearTeam(e.LINEAR_TEAM),
      "Use a Linear team key such as ENG.",
    );
    const teams = await linearQuery(
      e,
      "query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id } } }",
      { key: e.LINEAR_TEAM.toUpperCase() },
      call,
    );
    const teamId = teams?.teams?.nodes?.[0]?.id;
    assert(teamId, "Linear team " + e.LINEAR_TEAM + " was not found.");
    const d = await linearQuery(
      e,
      "mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }",
      { input: { teamId, title, description: body } },
      call,
    );
    assert(d?.issueCreate?.success, "Linear did not create the issue.");
    return {
      key: d.issueCreate.issue.identifier,
      url: d.issueCreate.issue.url,
    };
  }
  if (id === "jira") {
    assert(
      validJiraSite(e.JIRA_SITE),
      "Use your Jira Cloud site, such as acme.atlassian.net.",
    );
    assert(
      validJiraProject(e.JIRA_PROJECT),
      "Use a Jira project key such as OPS.",
    );
    const site = e.JIRA_SITE.toLowerCase();
    const r = await call("https://" + site + "/rest/api/3/issue", jiraAuth(e), {
      fields: {
        project: { key: e.JIRA_PROJECT },
        summary: title,
        issuetype: { name: e.JIRA_ISSUE_TYPE || "Task" },
        description: adfDoc(body),
      },
    });
    return { key: r.key, url: "https://" + site + "/browse/" + r.key };
  }
  if (id === "asana") {
    assert(
      validAsanaProject(e.ASANA_PROJECT),
      "Use the numeric Asana project ID from its URL.",
    );
    const r = await call(
      "https://app.asana.com/api/1.0/tasks",
      asanaAuth(e.ASANA_TOKEN),
      {
        data: { name: title, notes: body, projects: [e.ASANA_PROJECT] },
      },
    );
    return { key: "Task " + r.data.gid, url: r.data.permalink_url };
  }
  if (id === "webhook") {
    await post(e.TICKET_WEBHOOK, {
      type: "opportunity",
      title,
      body,
      match: {
        id: m.id,
        product: m.product,
        capability: m.capability,
        application: m.application,
        problem: m.problem,
        buyer: m.buyer,
        quote: m.quote,
        url: m.url,
        source: m.source,
        also: m.also || [],
        date: m.date,
        score: m.score,
      },
    });
    return { key: "Sent", url: "" };
  }
  throw new Problem("Unsupported ticket system.");
}
