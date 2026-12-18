// Weekly digest. Code computes every number and selects the evidence; a model, when one is
// connected, only writes the narrative and must cite match IDs from the supplied evidence.
import { readFileSync } from "node:fs";
import { generate } from "./agents.mjs";
import { models } from "./connectors.mjs";

const day = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const eventKey = (m) => (m.clusterId || m.storyId || m.id) + ":" + m.capId;

// Accepted events per capability in the last `days`, with the period before for comparison.
export function rankCapabilities(accepted, catalog, days, now = Date.now()) {
  const start = iso(now - days * day),
    before = iso(now - days * 2 * day),
    end = iso(now + day);
  const seen = new Set();
  const events = accepted.filter((m) => {
    const k = eventKey(m);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return catalog
    .map((c) => {
      const mine = events.filter((m) => m.capId === c.id);
      const current = mine.filter((m) => m.date >= start && m.date < end);
      const scored = current.filter((m) => Number.isFinite(m.score));
      return {
        id: c.id,
        product: c.product,
        capability: c.capability,
        availability: c.status,
        mentions: current.length,
        reports: current.reduce((t, m) => t + 1 + (m.also || []).length, 0),
        previous_period: mine.filter((m) => m.date >= before && m.date < start)
          .length,
        average_strength: scored.length
          ? +(scored.reduce((t, m) => t + m.score, 0) / scored.length).toFixed(
              1,
            )
          : null,
        latest:
          current
            .map((m) => m.date)
            .sort()
            .at(-1) || null,
      };
    })
    .filter((r) => r.mentions || r.previous_period)
    .sort(
      (a, b) =>
        b.mentions - a.mentions ||
        b.reports - a.reports ||
        b.previous_period - a.previous_period,
    );
}

const brief = (m) => ({
  id: m.id,
  product: m.product,
  capability: m.capability,
  availability: m.status,
  application: m.application,
  problem: m.problem,
  buyer: m.buyer,
  score: m.score ?? null,
  title: m.title,
  source: m.source,
  url: m.url,
  reports: 1 + (m.also || []).length,
  date: m.date,
});

export function facts(matches, catalog, stories, now = Date.now()) {
  const start = iso(now - 7 * day);
  const accepted = matches.filter((m) => m.review === "accepted");
  const week = accepted.filter((m) => m.date >= start);
  const ranked = rankCapabilities(accepted, catalog, 7, now);
  const byStrength = (a, b) =>
    (b.score ?? 0) - (a.score ?? 0) ||
    (b.also || []).length - (a.also || []).length;
  const seen = new Set();
  const strongest = [...week]
    .sort(byStrength)
    .filter((m) => !seen.has(eventKey(m)) && seen.add(eventKey(m)))
    .slice(0, 5);
  return {
    period: { start, end: iso(now) },
    counts: {
      stories_collected: stories,
      accepted_events: ranked.reduce((t, r) => t + r.mentions, 0),
      reports: ranked.reduce((t, r) => t + r.reports, 0),
      awaiting_review: matches.filter((m) => m.review === "pending").length,
    },
    top: ranked.filter((r) => r.mentions).slice(0, 5),
    rising: ranked
      .filter((r) => r.mentions > r.previous_period)
      .sort(
        (a, b) =>
          b.mentions - b.previous_period - (a.mentions - a.previous_period),
      )
      .slice(0, 5),
    unbuilt: ranked
      .filter((r) => r.mentions && r.availability !== "covered")
      .slice(0, 5),
    strongest: strongest.map(brief),
    waiting: matches
      .filter((m) => m.review === "pending")
      .sort(byStrength)
      .slice(0, 3)
      .map(brief),
  };
}

const prompt = () =>
  readFileSync(new URL("../agents/digest.txt", import.meta.url), "utf8");
const schema = {
  type: "object",
  properties: {
    headline: { type: "string" },
    summary: { type: "string" },
    highlights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          match_ids: { type: "array", items: { type: "string" } },
        },
        required: ["text", "match_ids"],
        additionalProperties: false,
      },
    },
  },
  required: ["headline", "summary", "highlights"],
  additionalProperties: false,
};

// Returns a narrative in which every highlight cites at least one supplied match.
export async function narrate(f, provider, settings, call) {
  if (!models.includes(provider)) return null;
  const evidence = [...f.strongest, ...f.waiting];
  const ids = new Set(evidence.map((m) => m.id));
  const plain = (s, max) =>
    typeof s === "string"
      ? s
          .replace(/https?:\/\/\S+/g, "")
          .replace(/[*_`#>[\]]/g, "")
          .trim()
          .slice(0, max)
      : "";
  const r = await generate(
    provider,
    settings,
    prompt(),
    { ...f, matches: evidence },
    call,
    schema,
  );
  return {
    headline: plain(r?.headline, 120),
    summary: plain(r?.summary, 700),
    highlights: (Array.isArray(r?.highlights) ? r.highlights : [])
      .map((h) => ({
        text: plain(h?.text, 300),
        match_ids: [
          ...new Set(
            (Array.isArray(h?.match_ids) ? h.match_ids : []).filter((id) =>
              ids.has(id),
            ),
          ),
        ],
      }))
      .filter((h) => h.text && h.match_ids.length)
      .slice(0, 5),
    provider,
  };
}

const sign = (r) => {
  const d = r.mentions - r.previous_period;
  return d > 0 ? "+" + d : String(d);
};
const label = { covered: "exists", roadmap: "on roadmap", gap: "not built" };

// Markdown that reads well in Slack, Discord and email.
export function render(digest) {
  const f = digest.facts,
    n = digest.narrative;
  const evidence = new Map(
    [...f.strongest, ...f.waiting].map((m) => [m.id, m]),
  );
  const link = (m) =>
    m.url ? `<${m.url}|${m.source || "Source"}>` : m.source || "";
  const lines = [
    `*${n?.headline || "Opportunity Map weekly digest"}*`,
    `${f.period.start} to ${f.period.end} · ${f.counts.accepted_events} accepted ${f.counts.accepted_events === 1 ? "event" : "events"} from ${f.counts.reports} ${f.counts.reports === 1 ? "report" : "reports"} · ${f.counts.stories_collected} ${f.counts.stories_collected === 1 ? "story" : "stories"} collected · ${f.counts.awaiting_review} awaiting review`,
  ];
  if (n?.summary) lines.push("", n.summary);
  if (n?.highlights?.length) {
    lines.push("", "*Highlights*");
    for (const h of n.highlights)
      lines.push(
        "• " +
          h.text +
          " (" +
          h.match_ids
            .map((id) => evidence.get(id))
            .filter(Boolean)
            .map(link)
            .join(", ") +
          ")",
      );
  }
  if (f.top.length) {
    lines.push("", "*Top capabilities*");
    for (const r of f.top)
      lines.push(
        `• ${r.product} / ${r.capability}: ${r.mentions} (${sign(r)} vs prior week) · ${label[r.availability] || r.availability}`,
      );
  }
  if (f.strongest.length) {
    lines.push("", "*Strongest evidence*");
    for (const m of f.strongest)
      lines.push(
        `• ${m.application} · ${m.product} / ${m.capability}${m.score ? ` · strength ${m.score}/5` : ""} · ${link(m)}`,
      );
  }
  if (!f.counts.accepted_events)
    lines.push("", "No accepted matches this week.");
  return lines.join("\n");
}

// Slack and generic hooks take {text}; Discord takes {content} with standard markdown links.
export function payload(url, digest) {
  const text = render(digest);
  if (/(^|\.)discord(app)?\.com$/i.test(new URL(url).hostname))
    return {
      content: text
        .replace(/<([^|>]+)\|([^>]+)>/g, "[$2](<$1>)")
        .replace(/^\*(.+)\*$/gm, "**$1**")
        .slice(0, 2000),
    };
  return /(^|\.)slack\.com$/i.test(new URL(url).hostname)
    ? { text }
    : { text, digest };
}
