// Semantic prefilter. Embeds stories and capabilities, ranks new stories by their closest
// capability and narrows each story's catalog before any model call.
import { api, assert, Problem } from "./connectors.mjs";

export const embedders = ["openai", "ollama", "voyage"];
const BATCH = 96;

export function embeddingModel(provider, env) {
  return provider === "openai"
    ? env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small"
    : provider === "ollama"
      ? env.OLLAMA_EMBEDDING_MODEL || "nomic-embed-text"
      : env.VOYAGE_MODEL;
}

// kind is "query" for capabilities and "document" for stories. Voyage uses it; others ignore it.
export async function embed(
  provider,
  env,
  texts,
  kind = "document",
  call = api,
) {
  assert(embedders.includes(provider), "Select an embedding provider.");
  const need = {
    openai: ["OPENAI_API_KEY"],
    ollama: ["OLLAMA_URL"],
    voyage: ["VOYAGE_MODEL", "VOYAGE_API_KEY"],
  }[provider].filter((k) => !env[k]);
  assert(!need.length, "Set " + need.join(", ") + " first.");
  const model = embeddingModel(provider, env);
  const json = { "Content-Type": "application/json" };
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const input = texts.slice(i, i + BATCH);
    let vectors;
    if (provider === "openai") {
      const r = await call(
        "https://api.openai.com/v1/embeddings",
        { ...json, Authorization: "Bearer " + env.OPENAI_API_KEY },
        { model, input },
      );
      vectors = [...(r.data || [])]
        .sort((a, b) => a.index - b.index)
        .map((d) => d.embedding);
    } else if (provider === "voyage") {
      const r = await call(
        "https://api.voyageai.com/v1/embeddings",
        { ...json, Authorization: "Bearer " + env.VOYAGE_API_KEY },
        { model, input, input_type: kind },
      );
      vectors = [...(r.data || [])]
        .sort((a, b) => a.index - b.index)
        .map((d) => d.embedding);
    } else {
      assert(
        new URL(env.OLLAMA_URL).protocol === "https:",
        "Hosted Ollama requires HTTPS.",
      );
      const r = await call(
        new URL("/api/embed", env.OLLAMA_URL),
        {
          ...json,
          ...(env.OLLAMA_TOKEN
            ? { Authorization: "Bearer " + env.OLLAMA_TOKEN }
            : {}),
        },
        { model, input },
      );
      vectors = r.embeddings;
    }
    if (
      !Array.isArray(vectors) ||
      vectors.length !== input.length ||
      !vectors.every((v) => Array.isArray(v) && v.length)
    )
      throw new Problem(
        "The embedding provider returned no usable vectors. Check the embedding model.",
      );
    out.push(...vectors);
  }
  return out;
}

export function cosine(a, b) {
  let dot = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}

export const capabilityText = (c) =>
  c.product + ": " + c.capability + ". Related terms: " + c.terms;
export const storyText = (s) => s.title + "\n" + String(s.text).slice(0, 4000);

// Returns stories ranked by their closest capability, each with its top-k capabilities.
// vectors(kind, texts) resolves embeddings, usually through a cache.
export async function rank(stories, caps, vectors, topK = 8) {
  if (!stories.length) return [];
  const capVectors = await vectors("query", caps.map(capabilityText));
  const storyVectors = await vectors("document", stories.map(storyText));
  return stories
    .map((story, i) => {
      const scored = caps
        .map((cap, j) => ({
          cap,
          similarity: cosine(storyVectors[i], capVectors[j]),
        }))
        .sort((a, b) => b.similarity - a.similarity);
      return {
        story,
        similarity: scored[0]?.similarity ?? 0,
        caps: scored.slice(0, topK),
      };
    })
    .sort((a, b) => b.similarity - a.similarity);
}
