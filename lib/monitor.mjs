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
  ai,
  collect,
  assert,
  Problem,
  safeURL,
  postPublic,
  scanned,
  serviceOf,
} from "./connectors.mjs";
import { ticketSystems, createTicket } from "./tickets.mjs";
import { retrieve, askFacts, answer, MAX_QUESTION } from "./ask.mjs";
import { facts, narrate, payload } from "./digest.mjs";
import { removals, additions, newCapabilities, termsOf } from "./suggest.mjs";
import {
  hostOf,
  sourceHosts,
  discoverFeed,
  staleSignals,
  queries,
} from "./discover.mjs";
import {
  buildCases,
  sample,
  runEval,
  fingerprint,
  MAX_CASES,
} from "./evals.mjs";
import { propose, selectExamples } from "./agents.mjs";
import { embed, embedders, embeddingModel, rank } from "./embed.mjs";
import { assign } from "./cluster.mjs";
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
// A window of source text around the first matched phrase, for reviewers.
export function excerpt(text, terms, size = 700) {
  const t = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length <= size) return t;
  const lower = t.toLowerCase();
  const at = Math.min(
    ...terms
      .map((x) => lower.indexOf(String(x).trim().toLowerCase()))
      .filter((i) => i >= 0),
    t.length,
  );
  const start = at === t.length ? 0 : Math.max(0, at - Math.floor(size / 3));
  const end = Math.min(t.length, start + size);
  return (start ? "…" : "") + t.slice(start, end) + (end < t.length ? "…" : "");
}
export async function initialize(db) {
  for (const sql of `
    CREATE TABLE IF NOT EXISTS config (id text PRIMARY KEY, payload text NOT NULL);
    CREATE TABLE IF NOT EXISTS stories (id text PRIMARY KEY, payload text NOT NULL, captured timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS matches (id text PRIMARY KEY, payload text NOT NULL, status text NOT NULL, created timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS activity (id bigserial PRIMARY KEY, happened timestamptz DEFAULT current_timestamp, note text NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id text PRIMARY KEY, started timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS feedback (id text PRIMARY KEY, payload text NOT NULL);
    CREATE TABLE IF NOT EXISTS suggestions (id text PRIMARY KEY, payload text NOT NULL, status text NOT NULL, created timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS evals (id text PRIMARY KEY, payload text NOT NULL, created timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS digests (id text PRIMARY KEY, payload text NOT NULL, created timestamptz DEFAULT current_timestamp);
    CREATE TABLE IF NOT EXISTS vectors (id text PRIMARY KEY, vector text NOT NULL, created timestamptz DEFAULT current_timestamp);
    ALTER TABLE matches ADD COLUMN IF NOT EXISTS reviewed timestamptz;
    ALTER TABLE matches ADD COLUMN IF NOT EXISTS cluster text;
    ALTER TABLE stories ADD COLUMN IF NOT EXISTS cluster text;
    UPDATE stories SET cluster = id WHERE cluster IS NULL;
    UPDATE matches SET cluster = payload::json->>'storyId' WHERE cluster IS NULL;
  `
    .split(";")
    .filter((s) => s.trim()))
    await db.query(sql);
}
export function monitor(db, env, deps = {}) {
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
  // Saved signals read per scan. Each is one fetch or search request.
  const signalLimit = () =>
    Math.max(1, Math.min(100, Number(env.SIGNAL_LIMIT) || 25));
  const log = (note) =>
    db.query("INSERT INTO activity(note) VALUES ($1)", [note]);
  const catalog = () => get("catalog", []);
  const options = () =>
    get("options", {
      organization: "",
      accent: "#c63d21",
      provider: "rules",
      reviewer: "rules",
      embedder: "off",
      hour: 12,
      enabled: false,
    });
  const connections = () => get("connections", {});
  // Weekly digest settings. day is 0 (Sunday) to 6, UTC. The webhook URL is a secret.
  const digestOptions = () =>
    get("digest", { enabled: false, day: 1, webhook: "" });
  async function config(id) {
    return { ...env, ...(await connections())[id] };
  }
  async function addStory(source, row, signal) {
    const id = hash(
      JSON.stringify([source, row.url, row.title, row.text]),
    ).slice(0, 32);
    const story = {
      ...row,
      id,
      source,
      url: safeURL(row.url),
      ...(signal ? { signal } : {}),
    };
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
    return selectExamples(rows, preferred);
  }
  let merged = 0;
  // Adds a story as an extra source on matches. Returns 1 if any match gained a source.
  async function attach(story, ids) {
    let changed = 0;
    for (const id of ids) {
      const row = (
        await db.query("SELECT payload FROM matches WHERE id=$1", [id])
      ).rows[0];
      if (!row) continue;
      const m = JSON.parse(row.payload);
      const also = m.also || [];
      if (
        m.storyId === story.id ||
        also.some((a) => a.storyId === story.id) ||
        also.length >= 20
      )
        continue;
      also.push({
        storyId: story.id,
        title: story.title,
        url: story.url,
        source: services[story.source]?.[0] || "Submitted signal",
        date: new Date().toISOString().slice(0, 10),
      });
      await db.query("UPDATE matches SET payload=$1 WHERE id=$2", [
        JSON.stringify({ ...m, also }),
        id,
      ]);
      changed = 1;
    }
    return changed;
  }
  async function clusterMatches(cluster) {
    return (
      await db.query("SELECT id FROM matches WHERE cluster=$1", [cluster])
    ).rows.map((r) => r.id);
  }
  // Gives every gathered story a cluster. Earlier clusters stay fixed.
  async function cluster(gathered, opts, settings) {
    const stories = [...gathered.values()];
    if (!stories.length) return;
    const known = new Map(
      (
        await db.query(
          "SELECT id, cluster FROM stories WHERE id = ANY($1) AND cluster IS NOT NULL",
          [stories.map((s) => s.id)],
        )
      ).rows.map((r) => [r.id, r.cluster]),
    );
    for (const s of stories) if (known.has(s.id)) s.cluster = known.get(s.id);
    const todo = stories.filter((s) => !s.cluster);
    if (!todo.length) return;
    const members = (
      await db.query(
        "SELECT payload, cluster FROM stories WHERE cluster IS NOT NULL AND captured > now() - interval '7 days' ORDER BY captured DESC LIMIT 500",
      )
    ).rows.map((r) => ({ ...JSON.parse(r.payload), cluster: r.cluster }));
    const options = {
      similarity: Number(env.CLUSTER_SIMILARITY || 0.9),
      titleOverlap: Number(env.CLUSTER_TITLE_OVERLAP || 0.6),
    };
    let assigned;
    try {
      assigned = await assign(todo, members, {
        ...options,
        vectors:
          opts.provider !== "rules" && embedders.includes(opts.embedder)
            ? (texts) => vectors(opts.embedder, settings, "document", texts)
            : undefined,
      });
    } catch (e) {
      await log("Clustering · " + publicError(e) + " Using URLs and titles.");
      assigned = await assign(todo, members, options);
    }
    for (const a of assigned) {
      gathered.get(a.id).cluster = a.cluster;
      await db.query("UPDATE stories SET cluster=$1 WHERE id=$2", [
        a.cluster,
        a.id,
      ]);
    }
  }
  async function compare(story, caps, opts, settings, similarity) {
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
      const cluster = story.cluster || story.id;
      // Another story in this cluster already matched this capability: record the extra source.
      const twin = (
        await db.query("SELECT payload FROM matches WHERE cluster=$1", [
          cluster,
        ])
      ).rows
        .map((r) => JSON.parse(r.payload))
        .find((m) => m.capId === cap.id && m.storyId !== story.id);
      if (twin) {
        merged += await attach(story, [twin.id]);
        continue;
      }
      const item = {
        id,
        title: story.title,
        storyId: story.id,
        clusterId: cluster,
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
        ...(cap.hits ? { hits: cap.hits } : {}),
        ...(similarity === undefined
          ? {}
          : { similarity: +similarity.toFixed(3) }),
        provider: opts.provider,
        reviewer: opts.reviewer,
      };
      const result = await db.query(
        "INSERT INTO matches(id,payload,status,cluster) VALUES($1,$2,'pending',$3) ON CONFLICT(id) DO NOTHING",
        [id, JSON.stringify(item), cluster],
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
    // One id or up to 100. Every id must exist before anything changes.
    const ids = [...new Set((Array.isArray(id) ? id : [id]).map(String))];
    assert(ids.length && ids.length <= 100, "Review 1 to 100 matches at once.");
    const rows = (
      await db.query("SELECT id, payload FROM matches WHERE id = ANY($1)", [
        ids,
      ])
    ).rows;
    assert(rows.length === ids.length, "Match not found.");
    for (const row of rows) {
      const payload = { ...JSON.parse(row.payload), reviewNote: note.trim() };
      await db.query(
        "UPDATE matches SET status=$1, payload=$2, reviewed=current_timestamp WHERE id=$3",
        [status, JSON.stringify(payload), row.id],
      );
    }
    await log(
      role +
        " marked " +
        (ids.length === 1 ? "a match " : ids.length + " matches ") +
        status,
    );
    return { reviewed: ids.length };
  }
  // Ticket setups an accepted match can be sent to, such as "linear" or "jira:2".
  // GitHub needs a token to write.
  async function ticketTargets() {
    const conns = await connections();
    return Object.keys(conns)
      .filter((k) => ticketSystems.includes(serviceOf(k)))
      .filter((k) => serviceOf(k) !== "github" || conns[k].GITHUB_TOKEN)
      .sort();
  }
  // Creates one issue per system per match. Repeats return the existing issue.
  async function ticket(id, system, role = "", call) {
    assert(
      ticketSystems.includes(serviceOf(system)) &&
        /^[a-z]+(:[2-5])?$/.test(String(system)),
      "Choose a ticket system.",
    );
    const row = (
      await db.query("SELECT payload, status FROM matches WHERE id=$1", [
        String(id),
      ])
    ).rows[0];
    assert(row, "Match not found.");
    assert(
      row.status === "accepted",
      "Accept the match before creating an issue.",
    );
    const m = JSON.parse(row.payload);
    const existing = (m.tickets || []).find((t) => t.system === system);
    if (existing) return { ...existing, existing: true };
    assert(
      (await ticketTargets()).includes(system),
      "Connect " + services[serviceOf(system)][0] + " with write access first.",
    );
    const made = await createTicket(
      serviceOf(system),
      await config(system),
      m,
      call,
    );
    const t = {
      system,
      key: String(made.key || "").slice(0, 60),
      url: safeURL(made.url),
      created: new Date().toISOString(),
    };
    // Re-read so a concurrent review note or ticket is not lost.
    const latest = JSON.parse(
      (await db.query("SELECT payload FROM matches WHERE id=$1", [String(id)]))
        .rows[0].payload,
    );
    latest.tickets = [...(latest.tickets || []), t];
    await db.query("UPDATE matches SET payload=$1 WHERE id=$2", [
      JSON.stringify(latest),
      String(id),
    ]);
    await log(
      role +
        " created " +
        services[serviceOf(system)][0] +
        " issue " +
        t.key +
        " from a match",
    );
    return t;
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
      created: new Date().toISOString(),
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
  // Cached by provider, model, kind and text, so unchanged stories and capabilities are embedded once.
  async function vectors(provider, settings, kind, texts) {
    const model = embeddingModel(provider, settings);
    const keys = texts.map((t) =>
      hash(JSON.stringify([provider, model, kind, t])),
    );
    const found = new Map(
      (
        await db.query("SELECT id, vector FROM vectors WHERE id = ANY($1)", [
          keys,
        ])
      ).rows.map((r) => [r.id, JSON.parse(r.vector)]),
    );
    const todo = keys.flatMap((k, i) => (found.has(k) ? [] : [i]));
    if (todo.length) {
      const made = await embed(
        provider,
        settings,
        todo.map((i) => texts[i]),
        kind,
      );
      for (const [n, i] of todo.entries()) {
        const v = made[n].map((x) => +x.toFixed(5));
        found.set(keys[i], v);
        await db.query(
          "INSERT INTO vectors(id, vector) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [keys[i], JSON.stringify(v)],
        );
      }
    }
    return keys.map((k) => found.get(k));
  }
  async function prefilter(stories, caps, provider, settings) {
    const topK = Number(env.PREFILTER_TOP_K || 8);
    const floor = Number(env.PREFILTER_MIN_SIMILARITY ?? 0.25);
    const ranked = await rank(
      stories,
      caps,
      (kind, texts) => vectors(provider, settings, kind, texts),
      topK,
    );
    // Literal keyword hits always pass and always reach the model.
    const kept = ranked
      .map((r) => {
        const hits = match(r.story, caps);
        const shortlist = [
          ...hits.map((h) => caps.find((c) => c.id === h.id)),
          ...r.caps.map((c) => c.cap),
        ].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
        return {
          story: r.story,
          caps: shortlist,
          similarity: r.similarity,
          rankScore: r.similarity + (hits.length ? 1 : 0),
          pass: hits.length > 0 || r.similarity >= floor,
        };
      })
      .filter((r) => r.pass)
      .sort((a, b) => b.rankScore - a.rankScore);
    await log(
      "Prefilter kept " +
        kept.length +
        " of " +
        stories.length +
        " new stories",
    );
    return kept;
  }
  async function run() {
    const caps = await catalog(),
      opts = await options(),
      conns = await connections();
    assert(caps.length, "Add a product capability first.");
    const ids = Object.keys(conns).filter((k) =>
      scanned(serviceOf(k), conns[k]),
    );
    const saved = await all("feedback", "WHERE id LIKE 'signal:%'");
    assert(ids.length || saved.length, "Connect a news source first.");
    const settings = {
      ...env,
      ...Object.assign({}, ...ai.map((m) => conns[m] || {})),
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
      async function ingest(id, e, signal) {
        try {
          const rows = await collect(id, e);
          for (const row of rows.filter((r) => r.text && r.title)) {
            const story = await addStory(id, row, signal);
            gathered.set(story.id, story);
          }
        } catch (e) {
          failed++;
          await log(services[id][0] + " · " + publicError(e));
        }
      }
      for (const key of ids)
        await ingest(serviceOf(key), { ...env, ...conns[key] });
      for (const row of saved.slice(0, signalLimit())) {
        const s = JSON.parse(row.payload);
        if (s.kind === "feed")
          await ingest("feed", { FEED_URL: s.value }, s.id);
        else if (s.kind === "link")
          await ingest("web", { PAGE_URL: s.value }, s.id);
        else if (conns.search)
          await ingest(
            "search",
            { ...env, ...conns.search, SEARCH_QUERY: s.value },
            s.id,
          );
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
      await cluster(gathered, opts, settings);
      merged = 0;
      const model = opts.provider !== "rules";
      const fresh = [],
        deferred = [],
        queued = new Set();
      const done = async (id) =>
        (await db.query("SELECT id FROM jobs WHERE id=$1", [id])).rowCount;
      for (const story of gathered.values()) {
        read++;
        if (!model) continue;
        const checkId = "checked:" + catalogKey + ":" + story.id;
        if (existing.has(story.id) || (await done(checkId))) continue;
        // One model call per event: later reports of a cluster join its matches.
        const c = story.cluster || story.id;
        if (queued.has(c)) {
          deferred.push(story);
          continue;
        }
        const twins = await clusterMatches(c);
        if (twins.length || (await done("cluster:" + catalogKey + ":" + c))) {
          if (twins.length) merged += await attach(story, twins);
          await db.query(
            "INSERT INTO jobs(id) VALUES($1) ON CONFLICT DO NOTHING",
            [checkId],
          );
          continue;
        }
        queued.add(c);
        fresh.push(story);
      }
      // Keyword mode scores every story. Model mode spends its call budget on the
      // stories the prefilter ranks highest, or on fresh stories in arrival order.
      let queue = model
        ? fresh.map((story) => ({ story, caps }))
        : [...gathered.values()].map((story) => ({ story, caps }));
      if (model && fresh.length && embedders.includes(opts.embedder))
        try {
          queue = await prefilter(fresh, caps, opts.embedder, settings);
        } catch (e) {
          await log("Prefilter · " + publicError(e) + " Using arrival order.");
        }
      for (const { story, caps: shortlist, similarity } of queue) {
        if (model) {
          if (attempts >= Number(env.MAX_MODEL_STORIES || 5)) break;
          attempts++;
        }
        try {
          added += await compare(story, shortlist, opts, settings, similarity);
          if (model)
            for (const id of [
              "checked:" + catalogKey + ":" + story.id,
              "cluster:" + catalogKey + ":" + (story.cluster || story.id),
            ])
              await db.query(
                "INSERT INTO jobs(id) VALUES($1) ON CONFLICT DO NOTHING",
                [id],
              );
        } catch (e) {
          failed++;
          await log("Model · " + publicError(e));
        }
      }
      for (const story of deferred) {
        const c = story.cluster || story.id;
        if (!(await done("cluster:" + catalogKey + ":" + c))) continue;
        merged += await attach(story, await clusterMatches(c));
        await db.query(
          "INSERT INTO jobs(id) VALUES($1) ON CONFLICT DO NOTHING",
          ["checked:" + catalogKey + ":" + story.id],
        );
      }
      const message =
        read +
        " items read · " +
        added +
        " new matches · " +
        merged +
        " duplicate reports merged · " +
        failed +
        " errors";
      await log(message);
      return { message, read, added, merged, failed };
    } finally {
      await db.query("DELETE FROM jobs WHERE id='running'");
    }
  }
  const modelSettings = async () => {
    const conns = await connections();
    return { ...env, ...Object.assign({}, ...ai.map((m) => conns[m] || {})) };
  };
  // Answers a question from accepted evidence. Without a model, returns the evidence only.
  async function ask(question, role = "", { call, now = Date.now() } = {}) {
    const q = typeof question === "string" ? question.trim() : "";
    assert(
      q.length >= 3 && q.length <= MAX_QUESTION,
      "Ask a question of 3 to " + MAX_QUESTION + " characters.",
    );
    // Each question may cost a model call, so each role gets a rolling hourly allowance.
    const who = (role || "Someone").split(" ")[0];
    const limit = Number(env.ASK_LIMIT_PER_HOUR || 30);
    const recent = (
      await db.query(
        "SELECT count(*)::int AS n FROM activity WHERE note LIKE $1 AND happened > now() - interval '1 hour'",
        [who + " %asked the map"],
      )
    ).rows[0].n;
    assert(
      recent < limit,
      "This role has asked " +
        limit +
        " questions in the last hour. Try again later.",
    );
    const accepted = (
      await db.query(
        "SELECT payload FROM matches WHERE status='accepted' ORDER BY created DESC LIMIT 2000",
      )
    ).rows.map((r) => JSON.parse(r.payload));
    const opts = await options(),
      settings = await modelSettings();
    let found,
      note = "";
    try {
      found = await retrieve(
        q,
        accepted,
        opts.embedder && opts.embedder !== "off"
          ? (kind, texts) => vectors(opts.embedder, settings, kind, texts)
          : null,
      );
    } catch (e) {
      note = "Search by meaning failed, so words were matched instead.";
      await log("Ask · " + publicError(e));
      found = await retrieve(q, accepted, null);
    }
    const f = askFacts(accepted, await catalog(), now);
    let result = null;
    if (found.evidence.length)
      try {
        result = await answer(
          q,
          found.evidence,
          f,
          opts.provider,
          settings,
          call,
        );
      } catch (e) {
        note = "The model did not answer: " + publicError(e);
        await log("Ask · " + publicError(e));
      }
    const cited = new Set((result?.points || []).flatMap((p) => p.match_ids));
    const byId = new Map(found.evidence.map((m) => [m.id, m]));
    const sources = (
      cited.size
        ? [...cited].map((id) => byId.get(id))
        : found.evidence.slice(0, 8)
    ).map((m) => ({
      id: m.id,
      date: m.date,
      product: m.product,
      capability: m.capability,
      application: m.application,
      quote: m.quote,
      source: m.source,
      url: m.url,
    }));
    await log((role || "Someone") + " asked the map");
    return {
      question: q,
      mode: found.mode,
      considered: found.evidence.length,
      accepted: accepted.length,
      ...(result || {
        enough_evidence: false,
        answer: !accepted.length
          ? "There is no accepted evidence yet. Review matches first."
          : models.includes(opts.provider)
            ? ""
            : "Select a proposer model under Models and schedule to get a written answer. The most relevant accepted matches are listed below.",
        points: [],
      }),
      note,
      sources,
    };
  }
  // Builds, stores and optionally delivers the digest for the week ending at `now`.
  async function digest({ now = new Date(), deliver = true, call } = {}) {
    const matches = (
      await db.query("SELECT payload, status FROM matches")
    ).rows.map((r) => ({ ...JSON.parse(r.payload), review: r.status }));
    const stories = (
      await db.query(
        "SELECT count(*)::int AS n FROM stories WHERE captured > $1",
        [new Date(now - 7 * 86400000)],
      )
    ).rows[0].n;
    const f = facts(matches, await catalog(), stories, +now);
    const opts = await options();
    let narrative = null;
    try {
      narrative = await narrate(f, opts.provider, await modelSettings(), call);
    } catch (e) {
      await log("Digest · " + publicError(e) + " Sent without a narrative.");
    }
    const result = { id: f.period.end, facts: f, narrative };
    await db.query(
      "INSERT INTO digests(id,payload) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, created=current_timestamp",
      [result.id, JSON.stringify(result)],
    );
    const settings = await digestOptions();
    if (deliver && settings.webhook) {
      try {
        await postPublic(settings.webhook, payload(settings.webhook, result));
        result.delivered = true;
        await log("Digest delivered to " + new URL(settings.webhook).hostname);
      } catch (e) {
        result.delivered = false;
        await log("Digest delivery · " + publicError(e));
      }
    }
    return result;
  }
  async function latestDigest(id) {
    const r = await db.query(
      id
        ? "SELECT payload FROM digests WHERE id=$1"
        : "SELECT payload FROM digests ORDER BY id DESC LIMIT 1",
      id ? [id] : [],
    );
    return r.rows[0] ? JSON.parse(r.rows[0].payload) : null;
  }
  // Finds catalog suggestions. Pending and rejected suggestions are never repeated.
  async function suggest({ call } = {}) {
    const caps = await catalog(),
      opts = await options(),
      settings = await modelSettings();
    const matches = (
      await db.query("SELECT payload, status FROM matches")
    ).rows.map((r) => ({ ...JSON.parse(r.payload), review: r.status }));
    const storyRows = (
      await db.query(
        "SELECT payload, cluster, captured FROM stories ORDER BY captured DESC LIMIT 2000",
      )
    ).rows;
    const stories = new Map(
      storyRows.map((r) => [
        JSON.parse(r.payload).id,
        { ...JSON.parse(r.payload), cluster: r.cluster, captured: r.captured },
      ]),
    );
    const found = [...removals(matches, caps)];
    let failed = 0;
    const model = models.includes(opts.provider);
    if (model) {
      // Accepted evidence the current phrases would have missed, per capability.
      const missed = caps
        .map((cap) => {
          const evidence = (review) =>
            matches
              .filter((m) => m.capId === cap.id && m.review === review)
              .map((m) => ({
                id: m.id,
                title: m.title,
                quote: m.quote,
                text: stories.get(m.storyId)?.text || "",
              }));
          return {
            cap,
            accepted: evidence("accepted")
              .filter((e) => !match(e, [cap]).length)
              .slice(0, 8),
            dismissed: evidence("dismissed").map((e) =>
              [e.title, e.quote, e.text].join(" "),
            ),
          };
        })
        .filter((x) => x.accepted.length)
        .sort((a, b) => b.accepted.length - a.accepted.length)
        .slice(0, 5);
      for (const { cap, accepted, dismissed } of missed)
        try {
          found.push(
            ...(await additions(
              cap,
              accepted,
              dismissed,
              opts.provider,
              settings,
              call,
            )),
          );
        } catch (e) {
          failed++;
          await log("Suggestions · " + publicError(e));
        }
      const matched = new Set(matches.map((m) => m.clusterId || m.storyId));
      const since = Date.now() - 30 * 86400000;
      const events = new Set();
      const unmatched = [...stories.values()].filter((st) => {
        const c = st.cluster || st.id;
        if (matched.has(c) || events.has(c) || +new Date(st.captured) < since)
          return false;
        events.add(c);
        return true;
      });
      try {
        found.push(
          ...(await newCapabilities(
            caps,
            unmatched.slice(0, 40),
            opts.provider,
            settings,
            call,
          )),
        );
      } catch (e) {
        failed++;
        await log("Suggestions · " + publicError(e));
      }
    }
    // Source discovery: feeds from productive sites, searches for proven capabilities, idle signals.
    const conns = await connections();
    const signals = (await all("feedback", "WHERE id LIKE 'signal:%'")).map(
      (r) => JSON.parse(r.payload),
    );
    const known = (await db.query("SELECT id FROM suggestions")).rows.map(
      (r) => r.id,
    );
    const idOf = (sg) =>
      hash(
        JSON.stringify([
          sg.type,
          sg.capId || "",
          sg.type === "new_capability"
            ? sg.capability.toLowerCase()
            : sg.term.toLowerCase(),
        ]),
      ).slice(0, 24);
    const accepted = matches.filter((m) => m.review === "accepted");
    const covered = new Set(
      [
        ...signals.filter((s) => s.kind === "feed").map((s) => s.value),
        ...Object.keys(conns)
          .filter((k) => serviceOf(k) === "feed")
          .map((k) => conns[k].FEED_URL),
      ]
        .map(hostOf)
        .filter(Boolean),
    );
    let probed = 0;
    for (const site of sourceHosts(accepted, covered)) {
      const sg = { type: "add_feed", term: site.host };
      if (known.includes(idOf(sg)) || probed === 5) continue;
      probed++;
      const feed = await discoverFeed(site.host, deps.fetchText);
      if (feed)
        found.push({
          ...sg,
          url: feed.url,
          reason:
            site.host +
            " produced " +
            site.events +
            " accepted events. Its feed has " +
            feed.items +
            " recent items.",
          evidence: site.ids.slice(0, 5),
        });
    }
    if (model && conns.search) {
      const groups = caps
        .map((cap) => ({
          cap,
          evidence: accepted
            .filter((m) => m.capId === cap.id)
            .slice(0, 5)
            .map((m) => ({ id: m.id, title: m.title, quote: m.quote })),
        }))
        .filter((g) => g.evidence.length >= 2)
        .sort((a, b) => b.evidence.length - a.evidence.length)
        .slice(0, 5);
      try {
        found.push(
          ...(await queries(
            groups,
            [
              ...signals
                .filter((s) => ["keyword", "topic"].includes(s.kind))
                .map((s) => s.value),
              ...Object.keys(conns)
                .filter((k) => serviceOf(k) === "search")
                .map((k) => conns[k].SEARCH_QUERY),
            ].filter(Boolean),
            opts.provider,
            settings,
            call,
          )),
        );
      } catch (e) {
        failed++;
        await log("Suggestions · " + publicError(e));
      }
    }
    const recent = [...stories.values()].filter(
      (st) => +new Date(st.captured) >= Date.now() - 30 * 86400000,
    );
    for (const { signal: s, reason } of staleSignals(
      signals,
      recent,
      accepted,
      Boolean(conns.search),
    ))
      found.push({
        type: "remove_signal",
        capId: s.id,
        kind: s.kind,
        term: s.value,
        reason,
        evidence: [],
      });
    const byMatch = new Map(matches.map((m) => [m.id, m]));
    let added = 0;
    for (const sg of found) {
      const id = idOf(sg);
      const evidence = sg.evidence
        .map((e) => byMatch.get(e) || stories.get(e))
        .filter(Boolean)
        .map((e) => ({
          title: e.title,
          url: e.url,
          source: e.source in services ? services[e.source][0] : e.source,
          ...(e.review ? { review: e.review } : {}),
        }));
      const r = await db.query(
        "INSERT INTO suggestions(id,payload,status) VALUES($1,$2,'pending') ON CONFLICT(id) DO NOTHING",
        [id, JSON.stringify({ ...sg, id, evidence })],
      );
      added += r.rowCount;
    }
    const message =
      added +
      " new suggestions" +
      (model
        ? ""
        : " · Select a proposer model to suggest phrases, capabilities and searches") +
      (failed ? " · " + failed + " errors" : "");
    await log("Suggestions · " + message);
    return { added, failed, message };
  }
  async function suggestions(status = "pending") {
    return (
      await db.query(
        "SELECT payload, status FROM suggestions WHERE status=$1 ORDER BY created DESC",
        [status],
      )
    ).rows.map((r) => ({ ...JSON.parse(r.payload), status: r.status }));
  }
  async function decide(id, decision, role, availability = "gap") {
    assert(["approved", "rejected"].includes(decision), "Approve or reject.");
    const row = (
      await db.query(
        "SELECT payload FROM suggestions WHERE id=$1 AND status='pending'",
        [String(id)],
      )
    ).rows[0];
    assert(row, "Suggestion not found or already decided.");
    const sg = JSON.parse(row.payload);
    const sourceTypes = ["add_feed", "add_query", "remove_signal"];
    if (decision === "approved" && sourceTypes.includes(sg.type)) {
      const saved = (await all("feedback", "WHERE id LIKE 'signal:%'")).map(
        (r) => JSON.parse(r.payload),
      );
      if (sg.type === "remove_signal")
        await db.query("DELETE FROM feedback WHERE id=$1", [
          "signal:" + sg.capId,
        ]);
      else {
        const kind = sg.type === "add_feed" ? "feed" : "keyword";
        const value = sg.type === "add_feed" ? sg.url : sg.term;
        assert(
          !saved.some(
            (s) =>
              s.kind === kind && s.value.toLowerCase() === value.toLowerCase(),
          ),
          "This source is already saved.",
        );
        assert(
          saved.length < signalLimit(),
          "Scans read " + signalLimit() + " saved signals. Remove one first.",
        );
        await signal({
          kind,
          value,
          note: "Suggested: " + String(sg.reason || "").slice(0, 400),
        });
      }
    } else if (decision === "approved") {
      const caps = await catalog();
      if (sg.type === "new_capability") {
        assert(
          ["covered", "roadmap", "gap"].includes(availability),
          "Choose availability.",
        );
        assert(
          !caps.some(
            (c) => c.product === sg.product && c.capability === sg.capability,
          ),
          "This capability already exists.",
        );
        caps.push({
          id: randomUUID(),
          product: sg.product,
          capability: sg.capability,
          terms: sg.term,
          status: availability,
        });
      } else {
        const cap = caps.find((c) => c.id === sg.capId);
        assert(cap, "The capability was removed.");
        const terms = termsOf(cap);
        const same = (t) => t.toLowerCase() === sg.term.toLowerCase();
        if (sg.type === "add_term" && !terms.some(same)) terms.push(sg.term);
        if (sg.type === "remove_term") {
          assert(
            terms.filter((t) => !same(t)).length,
            "Keep at least one phrase. Edit the capability instead.",
          );
          terms.splice(terms.findIndex(same), 1);
        }
        assert(terms.join(", ").length <= 700, "The phrase list is full.");
        cap.terms = terms.join(", ");
      }
      await put("catalog", caps);
    }
    await db.query("UPDATE suggestions SET status=$1 WHERE id=$2", [
      decision,
      String(id),
    ]);
    await log(role + " " + decision + " a suggestion");
  }
  // Labeled cases from review decisions, plus the review history used for examples.
  async function evalData(size = 20) {
    const stories = new Map(
      (await db.query("SELECT payload FROM stories")).rows.map((r) => {
        const st = JSON.parse(r.payload);
        return [st.id, st];
      }),
    );
    const reviewed = (
      await db.query(
        "SELECT payload, status, reviewed FROM matches WHERE status IN ('accepted','dismissed') ORDER BY reviewed DESC NULLS LAST, created DESC",
      )
    ).rows.map((r) => {
      const m = JSON.parse(r.payload);
      return {
        ...m,
        review: r.status,
        reviewedAt: r.reviewed ? new Date(r.reviewed).toISOString() : "",
        story: stories.get(m.storyId),
      };
    });
    const caps = await catalog();
    return {
      catalog: caps,
      cases: sample(buildCases(reviewed, caps), size),
      reviewed: reviewed.map(({ story, ...m }) => m),
    };
  }
  // Starts an eval in the background. Returns its id and a promise for tests.
  async function startEval({ size = 20, reps = 1, call } = {}) {
    assert(
      Number.isInteger(size) && size >= 4 && size <= MAX_CASES,
      "Choose 4 to " + MAX_CASES + " stories.",
    );
    assert(
      Number.isInteger(reps) && reps >= 1 && reps <= 3,
      "Choose 1 to 3 runs.",
    );
    const opts = await options(),
      settings = await modelSettings();
    assert(
      models.includes(opts.provider) && models.includes(opts.reviewer),
      "Select a proposer and reviewer model first.",
    );
    const data = await evalData(size);
    assert(
      data.cases.length >= 4,
      "Review at least four stories before running an evaluation.",
    );
    await db.query(
      "DELETE FROM jobs WHERE id='eval-running' AND started < now() - interval '1 hour'",
    );
    assert(
      (
        await db.query(
          "INSERT INTO jobs(id) VALUES('eval-running') ON CONFLICT DO NOTHING",
        )
      ).rowCount,
      "An evaluation is already running.",
    );
    const id = randomUUID();
    const base = {
      id,
      status: "running",
      started: new Date().toISOString(),
      config: {
        ...fingerprint(opts.provider, opts.reviewer, settings),
        stories: data.cases.length,
        reps,
        catalog: "full",
      },
      progress: [0, data.cases.length * reps],
    };
    const save = (p) =>
      db.query(
        "INSERT INTO evals(id,payload) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
        [id, JSON.stringify(p)],
      );
    await save(base);
    await log("Evaluation started on " + data.cases.length + " stories");
    const done = (async () => {
      try {
        const result = await runEval({
          ...data,
          provider: opts.provider,
          reviewer: opts.reviewer,
          env: settings,
          reps,
          call,
          onProgress: (n, total) =>
            n % 5 === 0 && save({ ...base, progress: [n, total] }),
        });
        await save({
          ...base,
          ...result,
          status: "done",
          finished: new Date().toISOString(),
          progress: [base.progress[1], base.progress[1]],
        });
        await log(
          "Evaluation finished · precision " +
            result.metrics.precision +
            " · recall " +
            result.metrics.recall +
            " · " +
            result.metrics.errors +
            " errors",
        );
      } catch (e) {
        await save({ ...base, status: "failed", error: publicError(e) });
        await log("Evaluation · " + publicError(e));
      } finally {
        await db.query("DELETE FROM jobs WHERE id='eval-running'");
      }
    })();
    return { id, done };
  }
  async function evals(id) {
    if (id) {
      const r = await db.query("SELECT payload FROM evals WHERE id=$1", [
        String(id),
      ]);
      assert(r.rows[0], "Evaluation not found.");
      return JSON.parse(r.rows[0].payload);
    }
    return (
      await db.query("SELECT payload FROM evals ORDER BY created DESC LIMIT 10")
    ).rows.map((r) => {
      const { rows, ...summary } = JSON.parse(r.payload);
      return summary;
    });
  }
  async function tick(now = new Date()) {
    const opts = await options();
    if (now.getUTCHours() < opts.hour) return;
    const date = now.toISOString().slice(0, 10);
    const claim = async (id) =>
      (
        await db.query(
          "INSERT INTO jobs(id) VALUES($1) ON CONFLICT DO NOTHING",
          [id],
        )
      ).rowCount;
    if (opts.enabled && (await claim("daily:" + date))) {
      try {
        await run();
      } catch (e) {
        await log(publicError(e));
      }
      const monday = new Date(now - ((now.getUTCDay() + 6) % 7) * 86400000)
        .toISOString()
        .slice(0, 10);
      if (await claim("suggest:" + monday))
        try {
          await suggest();
        } catch (e) {
          await log("Suggestions · " + publicError(e));
        }
    }
    const d = await digestOptions();
    if (
      d.enabled &&
      now.getUTCDay() === d.day &&
      (await claim("digest:" + date))
    )
      try {
        await digest({ now });
      } catch (e) {
        await log("Digest · " + publicError(e));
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
    ticket,
    ticketTargets,
    signalLimit,
    run,
    tick,
    digest,
    ask,
    latestDigest,
    suggest,
    suggestions,
    evalData,
    startEval,
    evals,
    decide,
    digestOptions,
  };
}
