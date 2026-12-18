// Prompt evals. Ground truth is the team's own review decisions: an accepted match says
// the story supports that capability, a dismissed match says it does not. Each case runs
// through the production proposer and reviewer. Past decisions about the story under test
// are never shown to the models as examples.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { propose, selectExamples } from "./agents.mjs";
import { Problem, models } from "./connectors.mjs";
import { match } from "./monitor.mjs";

const hash = (s) => createHash("sha256").update(s).digest("hex");
export const MAX_CASES = 50;

// Fingerprint of everything that changes model behavior, so runs can be compared.
export function fingerprint(provider, reviewer, env) {
  const text = (n) =>
    readFileSync(new URL("../agents/" + n + ".txt", import.meta.url), "utf8");
  const modelOf = (p) => env[p.toUpperCase() + "_MODEL"] || "";
  return {
    prompts: hash(text("propose") + text("verify")).slice(0, 12),
    proposer: provider + ":" + modelOf(provider),
    reviewer: reviewer + ":" + modelOf(reviewer),
  };
}

// reviewed: matches with review status and story text. Returns one case per story.
export function buildCases(reviewed, catalog) {
  const caps = new Set(catalog.map((c) => c.id));
  const byStory = new Map();
  for (const m of reviewed) {
    if (!caps.has(m.capId) || !m.story?.text) continue;
    const c = byStory.get(m.storyId) || {
      id: m.storyId,
      cluster: m.clusterId || m.storyId,
      story: {
        id: m.storyId,
        title: m.story.title,
        text: m.story.text,
        url: m.story.url || "",
      },
      labels: {},
    };
    c.labels[m.capId] ??= m.review === "accepted";
    byStory.set(m.storyId, c);
  }
  return [...byStory.values()];
}

// Deterministic, balanced sample: alternate stories with an accepted label and stories
// with only dismissed labels, in a stable hash order.
export function sample(cases, size = 20) {
  const order = (a, b) => hash(a.id).localeCompare(hash(b.id));
  const pos = cases
    .filter((c) => Object.values(c.labels).some(Boolean))
    .sort(order);
  const neg = cases
    .filter((c) => !Object.values(c.labels).some(Boolean))
    .sort(order);
  const out = [];
  while (out.length < Math.min(size, MAX_CASES) && (pos.length || neg.length)) {
    if (pos.length) out.push(pos.shift());
    if (neg.length && out.length < size) out.push(neg.shift());
  }
  return out;
}

export function metrics(rows) {
  const scored = rows.filter((r) => !r.error);
  const n = (f) => scored.filter(f).length;
  const tp = n((r) => r.label && r.predicted),
    fp = n((r) => !r.label && r.predicted),
    tn = n((r) => !r.label && !r.predicted),
    fn = n((r) => r.label && !r.predicted);
  const ratio = (a, b) => (b ? +(a / b).toFixed(3) : null);
  const precision = ratio(tp, tp + fp),
    recall = ratio(tp, tp + fn);
  return {
    pairs: scored.length,
    errors: rows.length - scored.length,
    tp,
    fp,
    tn,
    fn,
    precision,
    recall,
    specificity: ratio(tn, tn + fp),
    f1:
      precision && recall
        ? +((2 * precision * recall) / (precision + recall)).toFixed(3)
        : null,
    accuracy: ratio(tp + tn, scored.length),
  };
}

const spread = (values) => {
  const v = values.filter((x) => x !== null);
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return {
    mean: +mean.toFixed(3),
    min: Math.min(...v),
    max: Math.max(...v),
  };
};

// Runs every case `reps` times. API failures become error rows and are not scored.
export async function runEval({
  cases,
  catalog,
  reviewed,
  provider,
  reviewer,
  env,
  reps = 1,
  call,
  onProgress = () => {},
}) {
  if (!models.includes(provider) || !models.includes(reviewer))
    throw new Problem("Select a proposer and reviewer model first.");
  const history = reviewed
    .map((m) => ({ ...m, verdict: m.review }))
    .sort((a, b) =>
      String(b.reviewedAt || "").localeCompare(String(a.reviewedAt || "")),
    );
  const rows = [];
  let done = 0;
  for (let rep = 1; rep <= reps; rep++)
    for (const c of cases) {
      const examples = selectExamples(
        history,
        match(c.story, catalog).map((x) => x.id),
        (m) => m.storyId === c.id || (m.clusterId || m.storyId) === c.cluster,
      );
      const started = Date.now();
      let drafts = [],
        error = "";
      try {
        drafts = await propose(
          c.story,
          catalog,
          provider,
          reviewer,
          env,
          call,
          examples,
        );
      } catch (e) {
        if (
          !(
            e instanceof Problem &&
            /^(No evidence|The reviewer)/.test(e.message)
          )
        )
          error =
            e instanceof Problem
              ? e.message
              : "Request failed: " + (e?.name || "error");
      }
      const seconds = +((Date.now() - started) / 1000).toFixed(1);
      for (const [capId, label] of Object.entries(c.labels)) {
        const d = drafts.find((x) => x.capId === capId);
        const cap = catalog.find((x) => x.id === capId);
        rows.push({
          rep,
          story: c.id,
          title: c.story.title,
          url: c.story.url,
          capId,
          capability: cap.product + " / " + cap.capability,
          label,
          predicted: !!d,
          score: d?.score ?? null,
          reason: d?.reason || "",
          others: drafts
            .filter((x) => !(x.capId in c.labels))
            .map((x) => x.capId),
          seconds,
          ...(error ? { error } : {}),
        });
      }
      onProgress(++done, cases.length * reps);
    }
  const perRep = Array.from({ length: reps }, (_, i) =>
    metrics(rows.filter((r) => r.rep === i + 1)),
  );
  const first = rows.filter((r) => r.rep === 1);
  const positives = first.filter((r) => r.label).length;
  return {
    metrics: metrics(rows),
    reps: {
      count: reps,
      precision: spread(perRep.map((m) => m.precision)),
      recall: spread(perRep.map((m) => m.recall)),
      specificity: spread(perRep.map((m) => m.specificity)),
    },
    baselines: {
      // Keyword matching on the same pairs. Pairs found by keyword scans favor it on recall.
      keywords: metrics(
        first.map((r) => ({
          ...r,
          error: undefined,
          predicted: !!match(
            cases.find((c) => c.id === r.story).story,
            catalog.filter((x) => x.id === r.capId),
          ).length,
        })),
      ),
      // Always predicting a match.
      always_match: metrics(
        first.map((r) => ({ ...r, error: undefined, predicted: true })),
      ),
      positive_share: first.length
        ? +(positives / first.length).toFixed(3)
        : null,
    },
    cases: cases.length,
    rows,
  };
}
