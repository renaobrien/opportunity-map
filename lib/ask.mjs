// Ask the map. Code picks the evidence (by meaning when embeddings are on, by words
// otherwise) and computes the counts; the model may only answer from that evidence and
// must cite match IDs, which are checked here.
import { readFileSync } from "node:fs";
import { generate } from "./agents.mjs";
import { models } from "./connectors.mjs";
import { cosine } from "./embed.mjs";
import { rankCapabilities } from "./digest.mjs";

export const MAX_QUESTION = 500;
const STOP = new Set(
  "the and for are was were with that this from what which who whom whose why how when where does did have has had our your their its about into than then them they there these those been being any all some most more much many very can could should would will just only also not but you we us me my of to in on at by an as is it be or do if a".split(
    " ",
  ),
);
export const tokens = (s) =>
  String(s || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));

export const matchText = (m) =>
  [
    m.product,
    m.capability,
    m.application,
    m.problem,
    m.buyer,
    m.quote,
    m.title,
    m.reviewNote,
  ]
    .filter(Boolean)
    .join("\n");

// One entry per event and capability; later reports of an event add nothing new.
export function distinct(matches) {
  const seen = new Set();
  return matches.filter((m) => {
    const k = (m.clusterId || m.storyId || m.id) + ":" + m.capId;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Word overlap weighted by rarity. Questions with no matching words fall back to recency.
export function keywordRank(question, matches) {
  const q = [...new Set(tokens(question))];
  const docs = matches.map((m) => new Set(tokens(matchText(m))));
  const idf = Object.fromEntries(
    q.map((w) => [
      w,
      Math.log(1 + matches.length / (1 + docs.filter((d) => d.has(w)).length)),
    ]),
  );
  return matches
    .map((m, i) => ({
      m,
      score: q.reduce((t, w) => t + (docs[i].has(w) ? idf[w] : 0), 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score || String(b.m.date).localeCompare(String(a.m.date)),
    );
}

// vectors(kind, texts) returns embeddings, or is null when the prefilter is off.
export async function retrieve(question, matches, vectors, k = 25) {
  const pool = distinct(matches);
  const words = keywordRank(question, pool);
  if (!vectors || !pool.length)
    return { mode: "keywords", evidence: words.slice(0, k).map((r) => r.m) };
  const [qv] = await vectors("query", [question]);
  const dv = await vectors("document", pool.map(matchText));
  const byMeaning = pool
    .map((m, i) => ({ m, score: cosine(qv, dv[i]) }))
    .sort((a, b) => b.score - a.score);
  // Meaning first, plus the strongest literal hits so exact names are never missed.
  const out = [];
  for (const r of [
    ...byMeaning.slice(0, k - 5),
    ...words.filter((r) => r.score > 0).slice(0, 5),
    ...byMeaning.slice(k - 5),
  ])
    if (!out.includes(r.m) && out.length < k) out.push(r.m);
  return { mode: "meaning", evidence: out };
}

// Counts the model may quote. Everything else must come from cited evidence.
export function askFacts(accepted, catalog, now = Date.now()) {
  const recent = rankCapabilities(accepted, catalog, 30, now);
  const events = distinct(accepted);
  return {
    today: new Date(now).toISOString().slice(0, 10),
    accepted_events: events.length,
    capabilities: recent
      .map((r) => ({
        product: r.product,
        capability: r.capability,
        availability: r.availability,
        last_30_days: r.mentions,
        previous_30_days: r.previous_period,
        all_time: events.filter((m) => m.capId === r.id).length,
      }))
      .filter((r) => r.all_time)
      .slice(0, 40),
  };
}

const schema = {
  type: "object",
  properties: {
    enough_evidence: { type: "boolean" },
    answer: { type: "string" },
    points: {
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
  required: ["enough_evidence", "answer", "points"],
  additionalProperties: false,
};
const plain = (s, max) =>
  typeof s === "string"
    ? s
        .replace(/https?:\/\/\S+/g, "")
        .replace(/[*_`#>[\]]/g, "")
        .trim()
        .slice(0, max)
    : "";

export async function answer(question, evidence, f, provider, settings, call) {
  if (!models.includes(provider)) return null;
  const ids = new Set(evidence.map((m) => m.id));
  const r = await generate(
    provider,
    settings,
    readFileSync(new URL("../agents/ask.txt", import.meta.url), "utf8"),
    {
      question,
      facts: f,
      matches: evidence.map((m) => ({
        id: m.id,
        date: m.date,
        product: m.product,
        capability: m.capability,
        availability: m.status,
        application: m.application,
        problem: m.problem,
        buyer: m.buyer,
        quote: m.quote,
        source: m.source,
        other_reports: (m.also || []).length,
        review_note: m.reviewNote || "",
      })),
    },
    call,
    schema,
  );
  const points = (Array.isArray(r?.points) ? r.points : [])
    .map((p) => ({
      text: plain(p?.text, 400),
      match_ids: [
        ...new Set(
          (Array.isArray(p?.match_ids) ? p.match_ids : []).filter((id) =>
            ids.has(id),
          ),
        ),
      ],
    }))
    .filter((p) => p.text && p.match_ids.length)
    .slice(0, 6);
  const enough = r?.enough_evidence === true;
  // An answer that claims support but cites nothing valid is withheld.
  if (enough && !points.length)
    return {
      enough_evidence: false,
      withheld: true,
      answer:
        "The model's answer cited none of the supplied evidence, so it was withheld. The most relevant matches are listed below.",
      points: [],
      provider,
    };
  return {
    enough_evidence: enough,
    answer: plain(r?.answer, 1200),
    points,
    provider,
  };
}
