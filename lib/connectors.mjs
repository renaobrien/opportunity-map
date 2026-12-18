import https from "node:https";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { XMLParser } from "fast-xml-parser";
import { readTickets } from "./tickets.mjs";

// A fixed list of destinations prevents third-party content from choosing where credentials go.
// Each entry supplies the setup form with a display name, credential fields and access guidance.
// A trailing question mark marks an optional field.
export const services = {
  github: [
    "GitHub",
    ["GITHUB_REPO", "GITHUB_TOKEN?", "SCAN?"],
    "Enter owner/repository. Public repositories need no token to scan. For private repositories, grant read access to Contents and Issues on this repo only. Imports issues and releases. To create issues from accepted matches, use a fine-grained token with Issues read and write on this repo.",
  ],
  linear: [
    "Linear",
    ["LINEAR_TEAM", "LINEAR_API_KEY", "SCAN?"],
    "Enter the team key (such as ENG) and a personal API key from Settings → Security & access. Scans the team's 20 most recently updated issues, and creates issues in that team from accepted matches.",
  ],
  jira: [
    "Jira",
    [
      "JIRA_SITE",
      "JIRA_PROJECT",
      "JIRA_EMAIL",
      "JIRA_API_TOKEN",
      "JIRA_ISSUE_TYPE?",
      "SCAN?",
    ],
    "Jira Cloud only. Enter your site (such as acme.atlassian.net), a project key, the account email and an API token from id.atlassian.com. Scans the project's 20 most recently updated issues, and creates issues there from accepted matches. The issue type defaults to Task.",
  ],
  asana: [
    "Asana",
    ["ASANA_PROJECT", "ASANA_TOKEN", "SCAN?"],
    "Enter the numeric project ID from the project URL and a personal access token. Scans up to 20 open tasks, and creates tasks in that project from accepted matches.",
  ],
  webhook: [
    "Other ticket system (webhook)",
    ["TICKET_WEBHOOK"],
    "For any other tool. Accepted matches you send are posted as JSON (title, body and the match) to this HTTPS URL, for example a Zapier, Make or n8n hook that creates the ticket. Testing sends a test payload. The URL is encrypted and never shown again.",
  ],
  slack: [
    "Slack",
    ["SLACK_CHANNEL", "SLACK_BOT_TOKEN"],
    "Invite your app to the channel. Use the channel ID and a bot token with channels:history or groups:history. Reads recent messages only.",
  ],
  drive: [
    "Google Drive",
    ["DRIVE_FILE_ID", "DRIVE_ACCESS_TOKEN"],
    "Share a Google Doc with the connected account. Use the document ID and a Drive read-only OAuth access token. Refresh an expired token or configure a refresh token on the server.",
  ],
  notion: [
    "Notion",
    ["NOTION_PAGE_ID", "NOTION_TOKEN"],
    "Connect an integration with Read content to the page. Paste the page ID and integration secret. Reads top-level text blocks.",
  ],
  feed: [
    "RSS or Atom",
    ["FEED_URL"],
    "Use a public HTTPS feed. Only public HTTPS addresses on port 443 are supported.",
  ],
  web: [
    "Web page",
    ["PAGE_URL"],
    "Use a public HTTPS article, advisory or product announcement. Use the final URL after any redirects.",
  ],
  search: [
    "Brave Search",
    ["SEARCH_QUERY", "BRAVE_SEARCH_API_KEY"],
    "Choose a search phrase and supply a Brave Search API subscription key. Queries are sent to Brave.",
  ],
  openai: [
    "OpenAI",
    ["OPENAI_MODEL", "OPENAI_API_KEY"],
    "Choose a Responses API model ID available to your project and a project key with Responses access.",
  ],
  anthropic: [
    "Anthropic",
    ["ANTHROPIC_MODEL", "ANTHROPIC_API_KEY"],
    "Use an available Messages API model ID and a workspace API key.",
  ],
  ollama: [
    "Ollama",
    ["OLLAMA_MODEL", "OLLAMA_URL", "OLLAMA_TOKEN?"],
    "Use a hosted Ollama server. Configure OLLAMA_URL on the host and enter the model name here.",
  ],
  voyage: [
    "Voyage AI",
    ["VOYAGE_MODEL", "VOYAGE_API_KEY"],
    "Optional. Used only for the semantic prefilter, which ranks new stories by meaning before model calls. Enter an embedding model ID available to your account and an API key.",
  ],
};
export const models = ["openai", "anthropic", "ollama"];
// Services that analyze content rather than supply it.
export const ai = [...models, "voyage"];
export const secret = (k) => /TOKEN|KEY|SECRET|WEBHOOK/.test(k);
// Connected services that a scan reads: not models, not the send-only webhook, and not
// ticket systems whose scanning is switched off.
export const scanned = (id, conf = {}) =>
  !ai.includes(id) && id !== "webhook" && conf.SCAN !== "off";
// A service can have up to five setups: "github", then "github:2" to "github:5".
// Models have one each.
export const MAX_SETUPS = 5;
export const serviceOf = (key) => String(key).split(":")[0];
export const validKey = (key) => {
  const m = /^([a-z]+)(?::([2-5]))?$/.exec(String(key));
  return !!m && Object.hasOwn(services, m[1]) && !(m[2] && ai.includes(m[1]));
};
// A short label for a setup: its first required field that is not a secret.
export const setupLabel = (key, conf = {}) => {
  const field = services[serviceOf(key)][1].find(
    (f) => !f.endsWith("?") && !secret(f),
  );
  return field && conf[field] ? String(conf[field]).slice(0, 60) : "";
};
export function missing(id, env) {
  return services[id][1].filter(
    (k) =>
      !k.endsWith("?") &&
      !env[k] &&
      !(
        k === "DRIVE_ACCESS_TOKEN" &&
        env.DRIVE_REFRESH_TOKEN &&
        env.DRIVE_CLIENT_ID &&
        env.DRIVE_CLIENT_SECRET
      ),
  );
}
export class Problem extends Error {}
export const assert = (condition, message) => {
  if (!condition) throw new Problem(message);
};
export const plain = (s) =>
  String(s || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12000);
export function safeURL(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}
export async function api(
  url,
  headers = {},
  body,
  method = body ? "POST" : "GET",
) {
  const response = await fetch(url, {
    headers,
    method,
    body:
      body instanceof URLSearchParams
        ? body
        : body
          ? JSON.stringify(body)
          : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  assert(
    response.ok,
    "HTTP " +
      response.status +
      ({
        401: " · Check or refresh the credential.",
        403: " · Check scopes and resource access.",
        404: " · Check the resource or model ID and sharing.",
        429: " · Rate limit or quota reached.",
      }[response.status] || " · Check configuration."),
  );
  let text = "";
  for await (const part of response.body) {
    text += Buffer.from(part).toString("latin1");
    assert(
      text.length <= 4000000,
      "Response too large. Choose a smaller source.",
    );
  }
  text = Buffer.from(text, "latin1").toString("utf8");
  return response.headers.get("content-type")?.includes("json")
    ? JSON.parse(text)
    : text;
}
export async function publicText(raw, hops = 0) {
  const url = new URL(raw);
  assert(
    url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^[a-z0-9.-]+$/i.test(url.hostname),
    "Use a public HTTPS URL without credentials.",
  );
  const ips = await lookup(url.hostname, { all: true });
  assert(
    ips.length &&
      ips.every((i) => ipaddr.process(i.address).range() === "unicast"),
    "This address is outside the public internet.",
  );
  const ip = ips[0];
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      {
        agent: false,
        family: ip.family,
        lookup: (_, opts, cb) => cb(null, ip.address, ip.family),
        signal: AbortSignal.timeout(15000),
        headers: { "User-Agent": "OpportunityMap/1.0" },
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          hops < 4
        ) {
          res.resume();
          try {
            resolve(
              publicText(new URL(res.headers.location, url).href, hops + 1),
            );
          } catch {
            reject(new Problem("Invalid redirect."));
          }
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(
            new Problem(
              "HTTP " + res.statusCode + ". Use the final public address.",
            ),
          );
          return;
        }
        const chunks = [];
        let size = 0;
        res.on("data", (c) => {
          size += c.length;
          if (size > 2000000) res.destroy(new Problem("Page exceeds 2 MB."));
          else chunks.push(c);
        });
        res.on("error", reject);
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      },
    );
    request.on("error", reject);
  });
}
// Posts JSON to a public HTTPS address, pinned to the resolved IP. No redirects.
export async function postPublic(raw, body) {
  const url = new URL(raw);
  assert(
    url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^[a-z0-9.-]+$/i.test(url.hostname),
    "Use a public HTTPS webhook URL without credentials.",
  );
  const ips = await lookup(url.hostname, { all: true });
  assert(
    ips.length &&
      ips.every((i) => ipaddr.process(i.address).range() === "unicast"),
    "This address is outside the public internet.",
  );
  const ip = ips[0],
    data = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const request = https.request(
      url,
      {
        method: "POST",
        agent: false,
        family: ip.family,
        lookup: (_, opts, cb) => cb(null, ip.address, ip.family),
        signal: AbortSignal.timeout(15000),
        headers: {
          "Content-Type": "application/json",
          "Content-Length": data.length,
          "User-Agent": "OpportunityMap/1.0",
        },
      },
      (res) => {
        res.resume();
        res.statusCode >= 200 && res.statusCode < 300
          ? resolve(res.statusCode)
          : reject(
              new Problem("Webhook returned HTTP " + res.statusCode + "."),
            );
      },
    );
    request.on("error", reject);
    request.end(data);
  });
}
function row(title, text, url = "") {
  return {
    title: plain(title).slice(0, 180),
    text: plain(text),
    url: safeURL(url),
  };
}
export function feedRows(xml) {
  assert(!/<!DOCTYPE|<!ENTITY/i.test(xml), "Unsupported XML declarations.");
  const data = new XMLParser({
    ignoreAttributes: false,
    processEntities: false,
    parseTagValue: false,
  }).parse(xml);
  const rows =
    data.rss?.channel?.item || data.feed?.entry || data["rdf:RDF"]?.item;
  assert(rows, "No RSS or Atom entries found.");
  const str = (x) => x?.["#text"] || x;
  return [rows]
    .flat()
    .slice(0, 10)
    .map((e) => {
      const link = [e.link].flat()[0];
      return row(
        str(e.title),
        str(e.description || e.summary || e.content || e.title),
        link?.["@_href"] || link,
      );
    });
}
export async function collect(id, e, call = api) {
  assert(
    Object.hasOwn(services, id) && !ai.includes(id) && id !== "webhook",
    "Choose a supported source.",
  );
  assert(
    !missing(id, e).length,
    "Configure " + missing(id, e).join(", ") + " first.",
  );
  const auth = (t) => ({ Authorization: "Bearer " + t });
  if (id === "github") {
    assert(/^[\w.-]+\/[\w.-]+$/.test(e.GITHUB_REPO), "Use owner/repository.");
    const url = "https://api.github.com/repos/" + e.GITHUB_REPO;
    const headers = e.GITHUB_TOKEN ? auth(e.GITHUB_TOKEN) : {};
    const [releases, issues] = await Promise.all(
      ["releases", "issues"].map((p) =>
        call(url + "/" + p + "?per_page=5", headers),
      ),
    );
    return [...releases, ...issues.filter((i) => !i.pull_request)].map((i) =>
      row(
        i.title || i.name || i.tag_name,
        i.body || i.title || i.tag_name,
        i.html_url,
      ),
    );
  }
  if (id === "slack") {
    const r = await call(
      "https://slack.com/api/conversations.history?limit=10&channel=" +
        encodeURIComponent(e.SLACK_CHANNEL),
      auth(e.SLACK_BOT_TOKEN),
    );
    assert(
      r.ok,
      "Slack denied access. Verify bot scopes, channel membership and channel ID.",
    );
    return r.messages
      .filter((m) => m.text && !m.bot_id)
      .map((m) =>
        row(
          m.text,
          m.text,
          "https://slack.com/app_redirect?channel=" +
            encodeURIComponent(e.SLACK_CHANNEL),
        ),
      );
  }
  if (id === "drive") {
    let token = e.DRIVE_ACCESS_TOKEN;
    if (e.DRIVE_REFRESH_TOKEN && e.DRIVE_CLIENT_ID && e.DRIVE_CLIENT_SECRET) {
      token = (
        await call(
          "https://oauth2.googleapis.com/token",
          {},
          new URLSearchParams({
            client_id: e.DRIVE_CLIENT_ID,
            client_secret: e.DRIVE_CLIENT_SECRET,
            refresh_token: e.DRIVE_REFRESH_TOKEN,
            grant_type: "refresh_token",
          }),
        )
      ).access_token;
    }
    const key = encodeURIComponent(e.DRIVE_FILE_ID);
    const text = await call(
      "https://www.googleapis.com/drive/v3/files/" +
        key +
        "/export?mimeType=text%2Fplain",
      auth(token),
    );
    return [
      row(
        text.split("\n")[0] || "Google document",
        text,
        "https://docs.google.com/document/d/" + key + "/edit",
      ),
    ];
  }
  if (id === "notion") {
    const key = encodeURIComponent(e.NOTION_PAGE_ID);
    const result = await call(
      "https://api.notion.com/v1/blocks/" + key + "/children?page_size=100",
      { ...auth(e.NOTION_TOKEN), "Notion-Version": "2022-06-28" },
    );
    const lines = result.results
      .map((b) => b[b.type]?.rich_text?.map((t) => t.plain_text).join(""))
      .filter(Boolean);
    assert(lines.length, "No accessible top-level text on this page.");
    return [
      row(
        lines[0],
        lines.join("\n"),
        "https://www.notion.so/" + key.replaceAll("-", ""),
      ),
    ];
  }
  if (["linear", "jira", "asana"].includes(id))
    return (await readTickets(id, e, call)).map((t) =>
      row(t.title, t.text, t.url),
    );
  if (id === "search") {
    const r = await call(
      "https://api.search.brave.com/res/v1/web/search?count=5&q=" +
        encodeURIComponent(e.SEARCH_QUERY),
      { "X-Subscription-Token": e.BRAVE_SEARCH_API_KEY },
    );
    return (r.web?.results || []).map((i) =>
      row(i.title, i.description, i.url),
    );
  }
  if (id === "feed") return feedRows(await publicText(e.FEED_URL));
  if (id === "web") {
    const html = await publicText(e.PAGE_URL);
    return [
      row(
        html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
          new URL(e.PAGE_URL).hostname,
        html,
        e.PAGE_URL,
      ),
    ];
  }
  throw new Problem("Unsupported connector.");
}
