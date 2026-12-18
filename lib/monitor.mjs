// A scan collects source items, compares them with the catalog and queues matches for review.
// The daily scheduler and on-demand requests share the same PostgreSQL run lock.
import {
  randomUUID,
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import {
  services,
  models,
  collect,
  assert,
  Problem,
  safeURL,
} from "./connectors.mjs";
import { propose } from "./agents.mjs";
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export function seal(data, key) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", Buffer.from(hash(key), "hex"), iv);
  const bytes = Buffer.concat([c.update(JSON.stringify(data)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), bytes]).toString("base64");
}
export function unseal(data, key) {
  const bytes = Buffer.from(data, "base64"),
    d = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(hash(key), "hex"),
      bytes.subarray(0, 12),
    );
  d.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([d.update(bytes.subarray(28)), d.final()]).toString(),
  );
}
export const publicError = (e) =>
  e instanceof Problem
    ? e.message
    : "Connection failed. Check the address, permissions, or provider availability.";
export function match(row, catalog) {
  const text = (row.title + " " + row.text).toLowerCase();
  return catalog
    .map((c) => {
      const hits = [
        ...new Set(
          [c.capability, ...c.terms.split(",")]
            .map((t) => t.trim().toLowerCase())
            .filter((t) => t.length >= 2 && text.includes(t)),
        ),
      ];
      return { ...c, hits };
    })
    .filter((c) => c.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length);
}
export async function initialize(db) {
  for (const sql of `
    CREATE TABLE IF NOT EXISTS config (id text PRIMARY KEY, payload text NOT NULL);
    CREATE TABLE IF NOT EXISTS stories (id text PRIMARY KEY, payload text NOT NULL, captured timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS matches (id text PRIMARY KEY, payload text NOT NULL, status text NOT NULL, created timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS activity (id bigserial PRIMARY KEY, happened timestamptz DEFAULT current_timestamp, note text NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id text PRIMARY KEY, started timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS feedback (id text PRIMARY KEY, payload text NOT NULL);
    ALTER TABLE matches ADD COLUMN IF NOT EXISTS reviewed timestamptz;
  `
    .split(";")
    .filter((s) => s.trim()))
    await db.query(sql);
}
export function monitor(db, env) {
  const key = env.APP_SECRET;
  const all = async (table, tail = "") =>
    (await db.query("SELECT * FROM " + table + " " + tail)).rows;
  const get = async (id, fallback) => {
    const r = await db.query("SELECT payload FROM config WHERE id=$1", [id]);
    return r.rows[0] ? unseal(r.rows[0].payload, key) : fallback;
  };
  const put = async (id, data) =>
    db.query(
      "INSERT INTO config(id,payload) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
      [id, seal(data, key)],
    );
  const log = (note) =>
    db.query("INSERT INTO activity(note) VALUES ($1)", [note]);
  const catalog = () => get("catalog", []);
  const options = () =>
    get("options", {
      organization: "",
      accent: "#c63d21",
      provider: "rules",
      reviewer: "rules",
      hour: 12,
      enabled: false,
    });
  const connections = () => get("connections", {});
  async function config(id) {
    return { ...env, ...(await connections())[id] };
  }
  async function addStory(source, row) {
    const id = hash(
      JSON.stringify([source, row.url, row.title, row.text]),
    ).slice(0, 32);
    const story = { ...row, id, source, url: safeURL(row.url) };
    await db.query(
      "INSERT INTO stories(id,payload) VALUES($1,$2) ON CONFLICT(id) DO NOTHING",
      [id, JSON.stringify(story)],
    );
    return story;
  }
  // Recent human decisions, preferring capabilities the story already mentions.
  async function examples(preferred = []) {
    const rows = (
      await db.query(
        "SELECT payload, status FROM matches WHERE status IN ('accepted','dismissed') ORDER BY reviewed DESC NULLS LAST, created DESC LIMIT 200",
      )
    ).rows.map((r) => ({ ...JSON.parse(r.payload), verdict: r.status }));
    const rank = (m) => (preferred.includes(m.capId) ? 0 : 1);
    const pick = (verdict) =>
      rows
        .filter((m) => m.verdict === verdict)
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
  async function compare(story, caps, opts, settings) {
    let found = match(story, caps).map((c) => ({
      ...c,
      score: Math.min(5, c.hits.length),
      scoreSource: "keywords",
    }));
    if (opts.provider !== "rules") {
      let drafts;
      try {
        drafts = await propose(
          story,
          caps,
          opts.provider,
          opts.reviewer,
          settings,
          undefined,
          await examples(found.map((c) => c.id)),
        );
      } catch (e) {
        if (
          e instanceof Problem &&
          /^(No evidence|The reviewer)/.test(e.message)
        ) {
          await log(e.message);
          return 0;
        }
        throw e;
      }
      found = drafts.map((draft) => ({
        ...caps.find((c) => c.id === draft.capId),
        draft,
        score: draft.score,
        scoreSource: "model",
      }));
    }
    let count = 0;
    for (const cap of found.slice(0, 5)) {
      const id = hash(story.id + ":" + cap.id).slice(0, 24);
      const d = cap.draft;
      const quote = d?.quote || story.text.slice(0, 500);
      const item = {
        id,
        title: story.title,
        storyId: story.id,
        capId: cap.id,
        product: cap.product,
        capability: cap.capability,
        status: cap.status,
        application: d?.application || story.title,
        problem: d?.problem || quote,
        buyer: d?.buyer || "",
        date: new Date().toISOString().slice(0, 10),
        source: services[story.source]?.[0] || "Submitted signal",
        url: story.url,
        quote,
        reason: d?.reason || "Matched terms · " + cap.hits.join(", "),
        score: cap.score,
        scoreSource: cap.scoreSource,
        provider: opts.provider,
        reviewer: opts.reviewer,
      };
      const result = await db.query(
        "INSERT INTO matches(id,payload,status) VALUES($1,$2,'pending') ON CONFLICT(id) DO NOTHING",
        [id, JSON.stringify(item)],
      );
      count += result.rowCount;
    }
    return count;
  }
  async function review(id, status, note = "", role = "") {
    assert(
      ["accepted", "dismissed"].includes(status),
      "Select a review status.",
    );
    assert(
      typeof note === "string" && note.length <= 300,
      "Keep review notes to 300 characters.",
    );
    const row = (
      await db.query("SELECT payload FROM matches WHERE id=$1", [String(id)])
    ).rows[0];
    assert(row, "Match not found.");
    const payload = { ...JSON.parse(row.payload), reviewNote: note.trim() };
    await db.query(
      "UPDATE matches SET status=$1, payload=$2, reviewed=current_timestamp WHERE id=$3",
      [status, JSON.stringify(payload), String(id)],
    );
    await log(role + " marked a match " + status);
  }
  async function signal(b) {
    assert(
      ["link", "feed", "keyword", "topic"].includes(b.kind),
      "Invalid signal type.",
    );
    const value = typeof b.value === "string" ? b.value.trim() : "";
    assert(
      value && value.length <= 2000,
      "Check required fields and their length.",
    );
    const item = {
      id: randomUUID(),
      kind: b.kind,
      value,
      note: String(b.note || "").slice(0, 500),
      watch: String(b.watch || "").slice(0, 30),
    };
    if (["link", "feed"].includes(item.kind))
      assert(/^https:\/\//i.test(item.value), "Use an HTTPS URL.");
    await db.query("INSERT INTO feedback(id,payload) VALUES($1,$2)", [
      "signal:" + item.id,
      JSON.stringify(item),
    ]);
    return item;
  }
  async function run() {
    const caps = await catalog(),
      opts = await options(),
      conns = await connections();
    assert(caps.length, "Add a product capability first.");
    const ids = Object.keys(conns).filter((k) => !models.includes(k));
    const saved = await all("feedback", "WHERE id LIKE 'signal:%'");
    assert(ids.length || saved.length, "Connect a news source first.");
    const settings = {
      ...env,
      ...Object.assign({}, ...models.map((m) => conns[m] || {})),
    };
    await db.query(
      "DELETE FROM jobs WHERE id='running' AND started < now() - interval '30 minutes'",
    );
    const lock = await db.query(
      "INSERT INTO jobs(id) VALUES('running') ON CONFLICT DO NOTHING",
    );
    assert(lock.rowCount, "A scan is already in progress.");
    let read = 0,
      added = 0,
      failed = 0,
      attempts = 0;
    try {
      const gathered = new Map();
      async function ingest(id, e) {
        try {
          const rows = await collect(id, e);
          for (const row of rows.filter((r) => r.text && r.title)) {
            const story = await addStory(id, row);
            gathered.set(story.id, story);
          }
        } catch (e) {
          failed++;
          await log(services[id][0] + " · " + publicError(e));
        }
      }
      for (const id of ids) await ingest(id, { ...env, ...conns[id] });
      for (const row of saved.slice(0, 10)) {
        const s = JSON.parse(row.payload);
        if (s.kind === "feed") await ingest("feed", { FEED_URL: s.value });
        else if (s.kind === "link") await ingest("web", { PAGE_URL: s.value });
        else if (conns.search)
          await ingest("search", {
            ...env,
            ...conns.search,
            SEARCH_QUERY: s.value,
          });
        else {
          failed++;
          await log(
            "Keyword skipped. Enable a search provider or use an article URL.",
          );
        }
      }
      const existing = new Set(
        (await all("matches")).map((r) => JSON.parse(r.payload).storyId),
      );
      const catalogKey = hash(
        JSON.stringify([
          caps,
          opts.provider,
          opts.reviewer,
          settings.OPENAI_MODEL,
          settings.ANTHROPIC_MODEL,
          settings.OLLAMA_MODEL,
        ]),
      );
      for (const story of gathered.values()) {
        read++;
        const checkId = "checked:" + catalogKey + ":" + story.id;
        if (opts.provider !== "rules") {
          if (
            existing.has(story.id) ||
            (await db.query("SELECT id FROM jobs WHERE id=$1", [checkId]))
              .rowCount
          )
            continue;
          if (attempts >= Number(env.MAX_MODEL_STORIES || 5)) continue;
          attempts++;
        }
        try {
          added += await compare(story, caps, opts, settings);
          if (opts.provider !== "rules")
            await db.query(
              "INSERT INTO jobs(id) VALUES($1) ON CONFLICT DO NOTHING",
              [checkId],
            );
        } catch (e) {
          failed++;
          await log("Model · " + publicError(e));
        }
      }
      const message =
        read +
        " items read · " +
        added +
        " new matches · " +
        failed +
        " errors";
      await log(message);
      return { message, read, added, failed };
    } finally {
      await db.query("DELETE FROM jobs WHERE id='running'");
    }
  }
  async function tick(now = new Date()) {
    const opts = await options();
    if (!opts.enabled || now.getUTCHours() < opts.hour) return;
    const id = "daily:" + now.toISOString().slice(0, 10);
    const lock = await db.query(
      "INSERT INTO jobs(id) VALUES($1) ON CONFLICT DO NOTHING",
      [id],
    );
    if (!lock.rowCount) return;
    try {
      await run();
    } catch (e) {
      await log(publicError(e));
    }
  }
  return {
    all,
    get,
    put,
    log,
    catalog,
    options,
    connections,
    config,
    addStory,
    examples,
    compare,
    review,
    signal,
    run,
    tick,
  };
}
