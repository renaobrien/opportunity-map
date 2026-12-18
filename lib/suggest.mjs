// Catalog suggestions. Every suggestion is checked in code against its evidence and waits
// for an admin. Term removals need no model; additions and new capabilities do.
import { readFileSync } from "node:fs";
import { generate } from "./agents.mjs";
import { models } from "./connectors.mjs";

const prompt = (name) =>
  readFileSync(new URL("../agents/" + name + ".txt", import.meta.url), "utf8");
export const termsOf = (cap) =>
  cap.terms
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
// Keyword hits recorded on a match. Older matches keep them only in the reason text.
export const hitsOf = (m) =>
  Array.isArray(m.hits)
    ? m.hits
    : /^Matched terms · /.test(m.reason || "")
      ? m.reason.replace(/^Matched terms · /, "").split(", ")
      : [];

// Terms whose keyword matches are mostly dismissed.
export function removals(matches, catalog, min = 3) {
  const out = [];
  for (const cap of catalog) {
    const reviewed = matches.filter(
      (m) => m.capId === cap.id && ["accepted", "dismissed"].includes(m.review),
    );
    for (const term of termsOf(cap)) {
      const used = reviewed.filter((m) =>
        hitsOf(m).some((h) => norm(h) === norm(term)),
      );
      const dismissed = used.filter((m) => m.review === "dismissed").length,
        accepted = used.length - dismissed;
      if (dismissed >= min && accepted * 4 <= dismissed)
        out.push({
          type: "remove_term",
          capId: cap.id,
          product: cap.product,
          capability: cap.capability,
          term,
          reason:
            "Matched " +
            used.length +
            " reviewed stories: " +
            dismissed +
            " dismissed, " +
            accepted +
            " accepted.",
          evidence: used.slice(0, 5).map((m) => m.id),
        });
    }
  }
  return out;
}

const phraseSchema = {
  type: "object",
  properties: {
    phrases: {
      type: "array",
      items: {
        type: "object",
        properties: { phrase: { type: "string" }, reason: { type: "string" } },
        required: ["phrase", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["phrases"],
  additionalProperties: false,
};

// accepted: [{ id, title, quote, text }] that the current terms missed.
// dismissed: texts dismissed for the same capability, used to reject phrases that cause noise.
export async function additions(cap, accepted, dismissed, provider, env, call) {
  if (!models.includes(provider) || !accepted.length) return [];
  const r = await generate(
    provider,
    env,
    prompt("suggest-terms"),
    {
      capability: {
        product: cap.product,
        capability: cap.capability,
        current_phrases: termsOf(cap),
      },
      evidence: accepted.map(({ id, title, quote, text }) => ({
        id,
        title,
        quote,
        text: String(text || "").slice(0, 1500),
      })),
    },
    call,
    phraseSchema,
  );
  const have = new Set([cap.capability, ...termsOf(cap)].map(norm));
  const seen = new Set();
  return (Array.isArray(r?.phrases) ? r.phrases : [])
    .map((p) => ({ phrase: str(p?.phrase, 60), reason: str(p?.reason, 300) }))
    .filter(({ phrase }) => {
      const n = norm(phrase);
      if (
        n.length < 3 ||
        n.split(" ").length > 4 ||
        /[,<>]/.test(n) ||
        have.has(n) ||
        seen.has(n)
      )
        return false;
      seen.add(n);
      const support = accepted.filter((a) =>
        norm([a.title, a.quote, a.text].join(" ")).includes(n),
      );
      const noise = dismissed.filter((t) => norm(t).includes(n)).length;
      return support.length && noise <= support.length;
    })
    .slice(0, 5)
    .map(({ phrase, reason }) => ({
      type: "add_term",
      capId: cap.id,
      product: cap.product,
      capability: cap.capability,
      term: phrase,
      reason,
      evidence: accepted
        .filter((a) =>
          norm([a.title, a.quote, a.text].join(" ")).includes(norm(phrase)),
        )
        .map((a) => a.id)
        .slice(0, 5),
    }));
}

const capabilitySchema = {
  type: "object",
  properties: {
    capabilities: {
      type: "array",
      items: {
        type: "object",
        properties: {
          product: { type: "string" },
          capability: { type: "string" },
          terms: { type: "array", items: { type: "string" } },
          story_ids: { type: "array", items: { type: "string" } },
          reason: { type: "string" },
        },
        required: ["product", "capability", "terms", "story_ids", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["capabilities"],
  additionalProperties: false,
};

// stories: unmatched [{ id, cluster, title, text, url, source }]. Each suggestion needs two events.
export async function newCapabilities(catalog, stories, provider, env, call) {
  if (!models.includes(provider) || stories.length < 2) return [];
  const r = await generate(
    provider,
    env,
    prompt("suggest-capabilities"),
    {
      catalog: catalog.map(({ product, capability, terms }) => ({
        product,
        capability,
        terms,
      })),
      stories: stories.map(({ id, title, text }) => ({
        id,
        title,
        text: String(text || "").slice(0, 600),
      })),
    },
    call,
    capabilitySchema,
  );
  const byId = new Map(stories.map((s) => [s.id, s]));
  const existing = new Set(catalog.map((c) => norm(c.capability)));
  return (Array.isArray(r?.capabilities) ? r.capabilities : [])
    .flatMap((c) => {
      const product = str(c?.product, 100),
        capability = str(c?.capability, 120);
      const cited = [...new Set(Array.isArray(c?.story_ids) ? c.story_ids : [])]
        .map((id) => byId.get(id))
        .filter(Boolean);
      const events = new Set(cited.map((s) => s.cluster || s.id));
      const corpus = norm(cited.map((s) => s.title + " " + s.text).join(" "));
      const terms = [
        ...new Set(
          (Array.isArray(c?.terms) ? c.terms : [])
            .map((t) => str(t, 60).replace(/,/g, " "))
            .filter((t) => norm(t).length >= 3 && corpus.includes(norm(t))),
        ),
      ].slice(0, 6);
      if (
        !product ||
        !capability ||
        existing.has(norm(capability)) ||
        events.size < 2 ||
        !terms.length
      )
        return [];
      existing.add(norm(capability));
      return [
        {
          type: "new_capability",
          product,
          capability,
          term: terms.join(", "),
          reason: str(c?.reason, 300),
          evidence: cited.slice(0, 6).map((s) => s.id),
        },
      ];
    })
    .slice(0, 3);
}
