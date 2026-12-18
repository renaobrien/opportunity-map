import { readFileSync } from "node:fs";
import { api, models, missing, assert, Problem } from "./connectors.mjs";
const prompt = (name) =>
  readFileSync(new URL("../agents/" + name + ".txt", import.meta.url), "utf8");
// Each provider returns a different envelope. Callers receive the parsed JSON response.
// shared holds input that repeats across calls in a scan, such as the catalog. It is
// sent ahead of the per-call input so providers can reuse it from their prompt cache:
// Anthropic through cache_control breakpoints, OpenAI and Ollama through a stable prefix.
// Prefixes below the provider's minimum (about 1,024 tokens) are not cached and cost nothing extra.
export async function generate(
  provider,
  env,
  system,
  input,
  call = api,
  schema,
  shared,
) {
  assert(models.includes(provider), "Select a model provider.");
  assert(
    !missing(provider, env).length,
    "Set " + missing(provider, env).join(", ") + " first.",
  );
  const model = env[provider.toUpperCase() + "_MODEL"];
  const json = { "Content-Type": "application/json" };
  const messages = [
    {
      role: "user",
      content: JSON.stringify(shared ? { ...shared, ...input } : input),
    },
  ];
  let text;
  if (provider === "openai") {
    const r = await call(
      "https://api.openai.com/v1/responses",
      { ...json, Authorization: "Bearer " + env.OPENAI_API_KEY },
      {
        model,
        store: false,
        instructions: system,
        input: messages,
        max_output_tokens: 4000,
        ...(schema
          ? {
              text: {
                format: {
                  type: "json_schema",
                  name: "result",
                  schema,
                  strict: true,
                },
              },
            }
          : {}),
      },
    );
    text = r.output
      .flatMap((i) => i.content || [])
      .find((i) => i.type === "output_text")?.text;
  } else if (provider === "anthropic") {
    const r = await call(
      "https://api.anthropic.com/v1/messages",
      {
        ...json,
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      {
        model,
        max_tokens: 8000,
        system: [
          { type: "text", text: system, cache_control: { type: "ephemeral" } },
        ],
        messages: [
          {
            role: "user",
            content: [
              ...(shared
                ? [
                    {
                      type: "text",
                      text: JSON.stringify(shared),
                      cache_control: { type: "ephemeral" },
                    },
                  ]
                : []),
              { type: "text", text: JSON.stringify(input) },
            ],
          },
        ],
        ...(schema
          ? { output_config: { format: { type: "json_schema", schema } } }
          : {}),
      },
    );
    text = r.content.find((i) => i.type === "text")?.text;
  } else {
    assert(
      new URL(env.OLLAMA_URL).protocol === "https:",
      "Hosted Ollama requires HTTPS.",
    );
    const r = await call(
      new URL("/api/chat", env.OLLAMA_URL),
      {
        ...json,
        ...(env.OLLAMA_TOKEN
          ? { Authorization: "Bearer " + env.OLLAMA_TOKEN }
          : {}),
      },
      {
        model,
        stream: false,
        format: schema || "json",
        messages: [{ role: "system", content: system }, ...messages],
      },
    );
    text = r.message?.content;
  }
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
  } catch {
    throw new Problem(
      "Model returned no usable JSON. Check the model name and output limits.",
    );
  }
}
// Picks up to four accepted and four dismissed past decisions, preferring the given
// capabilities. rows are reviewed matches, newest first, with a verdict field.
export function selectExamples(rows, preferred = [], exclude = () => false) {
  const rank = (m) => (preferred.includes(m.capId) ? 0 : 1);
  const pick = (verdict) =>
    rows
      .filter((m) => m.verdict === verdict && !exclude(m))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 4);
  return [...pick("accepted"), ...pick("dismissed")].map((m) => ({
    capability_id: m.capId,
    product: m.product,
    capability: m.capability,
    application: m.application,
    quote: String(m.quote || "").slice(0, 300),
    verdict: m.verdict,
    note: m.reviewNote || "",
  }));
}
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (item) => object({ [item[0]]: { type: "array", items: item[1] } });
const text = { type: "string" };
export const schemas = {
  proposal: list([
    "opportunities",
    object({
      capability_id: text,
      application: text,
      problem: text,
      buyer: text,
      quote: text,
    }),
  ]),
  review: list([
    "verdicts",
    object({
      index: { type: "integer" },
      supported: { type: "boolean" },
      strength: { type: "integer" },
      reason: text,
    }),
  ]),
};
const str = (v, max = 400) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
// Propose up to three opportunities, check each one in code, then ask the reviewer
// to judge all survivors in one call. Examples are past human review decisions.
export async function propose(
  source,
  catalog,
  provider,
  reviewer,
  env,
  call = api,
  examples = [],
) {
  const ids = new Set(catalog.map((c) => c.id));
  const draft = await generate(
    provider,
    env,
    prompt("propose"),
    { source, examples },
    call,
    schemas.proposal,
    {
      catalog: catalog.map(({ id, product, capability, status, terms }) => ({
        id,
        product,
        capability,
        status,
        terms,
      })),
    },
  );
  const seen = new Set();
  const clean = [];
  for (const o of Array.isArray(draft?.opportunities)
    ? draft.opportunities
    : []) {
    const item = {
      capId: str(o?.capability_id, 100),
      application: str(o?.application),
      problem: str(o?.problem),
      buyer: str(o?.buyer),
      quote: typeof o?.quote === "string" ? o.quote : "",
    };
    if (
      !item.application ||
      !item.problem ||
      !ids.has(item.capId) ||
      seen.has(item.capId) ||
      item.quote.length < 8 ||
      item.quote.length > 400 ||
      !source.text.includes(item.quote)
    )
      continue;
    seen.add(item.capId);
    clean.push(item);
    if (clean.length === 3) break;
  }
  assert(clean.length, "No evidence-backed opportunity was returned.");
  const review = await generate(
    reviewer,
    env,
    prompt("verify"),
    {
      source,
      proposals: clean.map(({ capId, ...p }, index) => {
        const c = catalog.find((x) => x.id === capId);
        return { index, product: c.product, capability: c.capability, ...p };
      }),
      examples,
    },
    call,
    schemas.review,
  );
  const verdicts = Array.isArray(review?.verdicts) ? review.verdicts : [];
  const kept = clean.flatMap((p, index) => {
    const v = verdicts.find((x) => x?.index === index);
    if (v?.supported !== true) return [];
    const strength = Math.min(
      5,
      Math.max(1, Math.round(Number(v.strength)) || 1),
    );
    return [
      { ...p, score: strength, reason: str(v.reason), provider, reviewer },
    ];
  });
  assert(
    kept.length,
    "The reviewer did not confirm the match. Review this source manually.",
  );
  return kept;
}
