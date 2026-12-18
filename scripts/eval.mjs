// Runs the prompt eval locally against a deployment's reviewed stories, using the prompts in
// agents/ on this machine. Use it to test a prompt or model change before deploying.
//   MAP_URL, MAP_TOKEN (admin)          the deployment and its admin token
//   OPENAI_API_KEY / ANTHROPIC_API_KEY  provider keys, with OPENAI_MODEL / ANTHROPIC_MODEL
//   npm run eval -- --proposer anthropic --reviewer anthropic --size 20 --reps 1
import { mkdirSync, writeFileSync } from "node:fs";
import { runEval, fingerprint } from "../lib/evals.mjs";

const { MAP_URL, MAP_TOKEN } = process.env;
if (!MAP_URL || !MAP_TOKEN || new URL(MAP_URL).protocol !== "https:")
  throw Error("Provide MAP_URL (HTTPS) and an admin MAP_TOKEN.");
const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const proposer = arg("proposer", "anthropic"),
  reviewer = arg("reviewer", proposer);
const size = Number(arg("size", 20)),
  reps = Number(arg("reps", 1));
const post = async (data) => {
  const res = await fetch(new URL("/api/eval", MAP_URL), {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + MAP_TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Request failed");
  return result;
};
const data = await post({ export: true, size });
console.log(
  `${data.cases.length} stories · up to ${data.cases.length * reps * 2} model calls · ${proposer} proposes, ${reviewer} reviews`,
);
const result = await runEval({
  ...data,
  provider: proposer,
  reviewer,
  env: process.env,
  reps,
  onProgress: (n, total) => process.stdout.write(`\r${n}/${total}`),
});
console.log("\n");
const config = fingerprint(proposer, reviewer, process.env);
const row = (name, m) =>
  [
    name.padEnd(22),
    String(m.precision ?? "-").padEnd(10),
    String(m.recall ?? "-").padEnd(8),
    String(m.specificity ?? "-").padEnd(12),
    String(m.f1 ?? "-").padEnd(6),
    m.errors ? m.errors + " errors" : "",
  ].join("");
console.log("".padEnd(22) + "precision recall  specificity f1");
console.log(row("This run", result.metrics));
const [last] = (await post({})).filter((e) => e.status === "done");
if (last)
  console.log(
    row("Last hosted run", last.metrics) +
      `  (prompts ${last.config.prompts}, ${last.config.stories} stories)`,
  );
console.log(row("Keyword matching", result.baselines.keywords));
console.log(row("Always match", result.baselines.always_match));
if (reps > 1)
  console.log(
    `\nAcross ${reps} runs: precision ${result.reps.precision.min}–${result.reps.precision.max}, recall ${result.reps.recall.min}–${result.reps.recall.max}`,
  );
mkdirSync("eval-results", { recursive: true });
const file = `eval-results/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify({ config, ...result }, null, 1));
console.log(
  `\nPrompts ${config.prompts}. Per-case results in ${file}. It contains source text; keep it private.`,
);
