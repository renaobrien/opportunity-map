// Source discovery. Suggests feeds from sites that produce accepted evidence, search queries
// for well-evidenced capabilities, and removal of saved signals that add nothing.
import { readFileSync } from "node:fs";
import { generate } from "./agents.mjs";
import { models, publicText, feedRows } from "./connectors.mjs";

// Hosts that are connectors or platforms rather than publishers with their own feeds.
const PLATFORMS =
  /(^|\.)(github\.com|slack\.com|notion\.so|notion\.site|google\.com|googleusercontent\.com|youtube\.com|x\.com|twitter\.com|linkedin\.com|facebook\.com|reddit\.com|medium\.com)$/i;
export const hostOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:"
      ? u.hostname.toLowerCase().replace(/^www\./, "")
      : "";
  } catch {
    return "";
  }
};

// Sites with at least `min` accepted events, most productive first.
export function sourceHosts(accepted, known, min = 2) {
  const count = new Map();
  for (const m of accepted) {
    const hosts = new Set(
      [m.url, ...(m.also || []).map((a) => a.url)].map(hostOf).filter(Boolean),
    );
    for (const h of hosts) {
      if (PLATFORMS.test(h) || known.has(h)) continue;
      const entry = count.get(h) || { host: h, events: new Set(), ids: [] };
      entry.events.add(m.clusterId || m.storyId || m.id);
      entry.ids.push(m.id);
      count.set(h, entry);
    }
  }
  return [...count.values()]
    .filter((e) => e.events.size >= min)
    .sort((a, b) => b.events.size - a.events.size)
    .map((e) => ({ host: e.host, events: e.events.size, ids: e.ids }));
}

export function feedLinks(html, base) {
  const out = [];
  for (const tag of String(html).match(/<link\b[^>]*>/gi) || []) {
    const attr = (name) =>
      tag.match(new RegExp(name + "\\s*=\\s*[\"']([^\"']+)[\"']", "i"))?.[1];
    if (
      /alternate/i.test(attr("rel") || "") &&
      /(rss|atom)\+xml/i.test(attr("type") || "") &&
      attr("href")
    )
      try {
        out.push(new URL(attr("href").replace(/&amp;/g, "&"), base).href);
      } catch {}
  }
  return out;
}

// Finds a working feed for a host: advertised links first, then common paths.
// Returns { url, items } or null. Every candidate must parse with at least one item.
export async function discoverFeed(host, fetchText = publicText) {
  const base = "https://" + host + "/";
  let candidates = [];
  try {
    candidates = feedLinks(await fetchText(base), base);
  } catch {}
  candidates.push(
    ...["feed", "rss", "feed.xml", "rss.xml", "atom.xml", "index.xml"].map(
      (p) => base + p,
    ),
  );
  const tried = new Set();
  for (const url of candidates) {
    if (tried.size >= 4) break;
    if (tried.has(url) || hostOf(url) !== host) continue;
    tried.add(url);
    try {
      const rows = feedRows(await fetchText(url));
      if (rows.length) return { url, items: rows.length };
    } catch {}
  }
  return null;
}

// Saved signals that cost scan slots without producing accepted evidence.
export function staleSignals(signals, stories, accepted, hasSearch, min = 15) {
  const acceptedStories = new Set(accepted.map((m) => m.storyId));
  const out = [];
  for (const s of signals) {
    if (["keyword", "topic"].includes(s.kind) && !hasSearch) {
      out.push({
        signal: s,
        reason:
          "Skipped on every scan because no search provider is connected.",
      });
      continue;
    }
    const mine = stories.filter((st) => st.signal === s.id);
    const hits = mine.filter((st) => acceptedStories.has(st.id)).length;
    if (mine.length >= min && !hits)
      out.push({
        signal: s,
        reason:
          "Collected " +
          mine.length +
          " stories in the last 30 days with no accepted matches.",
      });
  }
  return out;
}

const schema = {
  type: "object",
  properties: {
    queries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          query: { type: "string" },
          capability_id: { type: "string" },
          reason: { type: "string" },
        },
        required: ["query", "capability_id", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["queries"],
  additionalProperties: false,
};
const words = (s) =>
  new Set(
    String(s || "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 4),
  );

// groups: [{ cap, evidence: [{ id, title, quote }] }]. existing: current query strings.
export async function queries(groups, existing, provider, env, call) {
  if (!models.includes(provider) || !groups.length) return [];
  const r = await generate(
    provider,
    env,
    readFileSync(
      new URL("../agents/suggest-queries.txt", import.meta.url),
      "utf8",
    ),
    {
      capabilities: groups.map(({ cap, evidence }) => ({
        id: cap.id,
        product: cap.product,
        capability: cap.capability,
        phrases: cap.terms,
        evidence: evidence.map(({ title, quote }) => ({ title, quote })),
      })),
      existing_queries: existing,
    },
    call,
    schema,
  );
  const have = new Set(existing.map((q) => q.toLowerCase().trim()));
  const out = [];
  for (const q of Array.isArray(r?.queries) ? r.queries : []) {
    const query =
      typeof q?.query === "string"
        ? q.query
            .replace(/["'`:]/g, "")
            .replace(/\s+/g, " ")
            .trim()
        : "";
    const group = groups.find((g) => g.cap.id === q?.capability_id);
    const n = query.split(" ").length;
    if (!group || n < 2 || n > 6 || query.length > 80) continue;
    if (have.has(query.toLowerCase())) continue;
    const vocab = words(
      [
        group.cap.capability,
        group.cap.terms,
        ...group.evidence.map((e) => e.title + " " + e.quote),
      ].join(" "),
    );
    if (![...words(query)].some((w) => vocab.has(w))) continue;
    have.add(query.toLowerCase());
    out.push({
      type: "add_query",
      capId: group.cap.id,
      product: group.cap.product,
      capability: group.cap.capability,
      term: query,
      reason: typeof q.reason === "string" ? q.reason.slice(0, 300) : "",
      evidence: group.evidence.map((e) => e.id).slice(0, 5),
    });
    if (out.length === 3) break;
  }
  return out;
}
