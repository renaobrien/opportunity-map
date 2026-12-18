import { readFileSync } from "node:fs";
import { api, models, missing, assert, Problem } from "./connectors.mjs";
const prompt = (name) =>
  readFileSync(new URL("../agents/" + name + ".txt", import.meta.url), "utf8");
// Each provider returns a different envelope. Callers receive the parsed JSON response.
export async function generate(provider, env, system, input, call = api) {
  assert(models.includes(provider), "Select a model provider.");
  assert(
    !missing(provider, env).length,
    "Set " + missing(provider, env).join(", ") + " first.",
  );
  const model = env[provider.toUpperCase() + "_MODEL"];
  const json = { "Content-Type": "application/json" };
  const messages = [{ role: "user", content: JSON.stringify(input) }];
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
        max_output_tokens: 1500,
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
      { model, max_tokens: 1200, system, messages },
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
        format: "json",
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
export async function propose(
  source,
  catalog,
  provider,
  reviewer,
  env,
  call = api,
) {
  const draft = await generate(
    provider,
    env,
    prompt("propose"),
    { source, catalog },
    call,
  );
  assert(
    ["application", "problem", "quote"].every(
      (k) => typeof draft?.[k] === "string" && draft[k].trim(),
    ),
    "No evidence-backed opportunity was returned.",
  );
  assert(
    draft.quote.length <= 400 &&
      draft.quote.length >= 8 &&
      source.text.includes(draft.quote),
    "The proposed quote was not found verbatim in the source.",
  );
  const clean = Object.fromEntries(
    ["application", "problem", "product", "capability", "buyer", "quote"].map(
      (k) => [k, typeof draft[k] === "string" ? draft[k].slice(0, 400) : ""],
    ),
  );
  const review = await generate(
    reviewer,
    env,
    prompt("verify"),
    { source, proposal: clean },
    call,
  );
  assert(
    review?.supported === true,
    "The reviewer did not confirm the match. Review this source manually.",
  );
  return {
    ...clean,
    reason: String(review.reason || "").slice(0, 400),
    provider,
    reviewer,
  };
}
