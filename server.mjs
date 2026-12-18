import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID, timingSafeEqual, createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";
import {
  initialize,
  monitor,
  publicError,
  hash,
  excerpt,
} from "./lib/monitor.mjs";
import {
  services,
  secret,
  models,
  ai,
  collect,
  missing,
  Problem,
  assert,
  postPublic,
  serviceOf,
  validKey,
  setupLabel,
  MAX_SETUPS,
} from "./lib/connectors.mjs";
import { ticketSystems, ticketSources } from "./lib/tickets.mjs";
import { generate } from "./lib/agents.mjs";
import { mcp } from "./lib/mcp.mjs";
import { embed, embedders } from "./lib/embed.mjs";
// Serve only the browser assets listed here. Configuration secrets and agent code stay on the server.
const files = {
  "index.html": "text/html",
  "map.css": "text/css",
  "workspace.css": "text/css",
  "workspace.js": "text/javascript",
  "map-labels.js": "text/javascript",
  "map-parts.js": "text/javascript",
  "map.js": "text/javascript",
  "config.js": "text/javascript",
};
const clean = (s, max = 180) => {
  assert(
    typeof s === "string" &&
      s.trim() &&
      s.length <= max &&
      !Object.hasOwn(Object.prototype, s.trim()),
    "Check required fields and their length.",
  );
  return s.trim();
};
const equal = (a, b) =>
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
// The HTTP API and scheduler share one database. Role checks run before private workspace actions.
export async function createApp(db, env, deps = {}) {
  assert(
    env.APP_SECRET?.length >= 32 && env.ADMIN_TOKEN?.length >= 24,
    "Set APP_SECRET and ADMIN_TOKEN to different random secrets.",
  );
  assert(env.APP_SECRET !== env.ADMIN_TOKEN, "Use separate secrets.");
  await initialize(db);
  const store = monitor(db, env, deps);
  const agentTools = mcp(store, db);
  const roles = {
    admin: env.ADMIN_TOKEN,
    editor: env.EDITOR_TOKEN,
    viewer: env.VIEWER_TOKEN,
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    const send = (data, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    try {
      const path = new URL(req.url, "http://server").pathname;
      const file = path === "/" ? "index.html" : path.slice(1);
      if (req.method === "GET" && Object.hasOwn(files, file)) {
        let text = await readFile(new URL(file, import.meta.url), "utf8");
        if (file === "index.html")
          text = text.replace(
            '<html lang="en">',
            '<html lang="en" data-hosted="true">',
          );
        res.writeHead(200, { "Content-Type": files[file] + "; charset=utf-8" });
        res.end(text);
        return;
      }
      if (path === "/healthz") {
        await db.query("SELECT 1");
        return send({ ok: true });
      }
      const token = (req.headers.authorization || "").replace(/^Bearer /, "");
      // MCP accepts bearer tokens only, never cookies, and refuses browser origins.
      if (path === "/mcp") {
        if (req.method !== "POST") {
          res.setHeader("Allow", "POST");
          return send({ error: "Use POST." }, 405);
        }
        if (req.headers.origin)
          return send({ error: "Browser origins are not accepted." }, 403);
        const role = Object.keys(roles).find(
          (k) => roles[k]?.length >= 24 && equal(token, roles[k]),
        );
        if (!role) {
          res.setHeader("WWW-Authenticate", "Bearer");
          return send({ error: "Access denied. Send a workspace token." }, 401);
        }
        let raw = "";
        req.setEncoding("utf8");
        for await (const part of req) {
          raw += part;
          assert(raw.length <= 50000, "Request too large.");
        }
        let message;
        try {
          message = JSON.parse(raw);
        } catch {
          return send(
            {
              jsonrpc: "2.0",
              id: null,
              error: { code: -32700, message: "Parse error." },
            },
            400,
          );
        }
        const result = await agentTools(message, role);
        if (!result) {
          res.writeHead(202);
          return res.end();
        }
        return send(result);
      }
      if (!path.startsWith("/api/")) return send({ error: "Not found" }, 404);
      const cookie =
        (req.headers.cookie || "")
          .split("; ")
          .find((c) => c.startsWith("__Host-map="))
          ?.split("=")[1] || "";
      const sign = (r, t) =>
        createHmac("sha256", env.APP_SECRET)
          .update(r + ":" + t + ":" + roles[r])
          .digest("hex");
      const [who, expires, sig] = cookie.split(".");
      const viaCookie =
        Object.hasOwn(roles, who) &&
        roles[who]?.length >= 24 &&
        Number(expires) > Date.now() &&
        sig &&
        equal(sig, sign(who, expires));
      const role = viaCookie
        ? who
        : Object.keys(roles).find(
            (k) => roles[k]?.length >= 24 && equal(token, roles[k]),
          );
      if (path === "/api/logout" && req.method === "POST") {
        res.setHeader(
          "Set-Cookie",
          "__Host-map=; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=0",
        );
        return send({ ok: true });
      }
      if (!role)
        return send(
          { error: "Access denied. Check your workspace access token." },
          401,
        );
      if (path === "/api/login" && req.method === "POST") {
        const t = Date.now() + 28800000;
        res.setHeader(
          "Set-Cookie",
          "__Host-map=" +
            role +
            "." +
            t +
            "." +
            sign(role, t) +
            "; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=28800",
        );
        return send({ ok: true });
      }
      if (path === "/api/workspace" && req.method === "GET") {
        const conns = await store.connections(),
          options = await store.options();
        const matches = (
          await store.all(
            "matches",
            "WHERE status <> 'dismissed' ORDER BY created DESC LIMIT 500",
          )
        ).map((r) => ({ ...JSON.parse(r.payload), review: r.status }));
        // Pending matches carry a source excerpt so reviewers can check the quote in context.
        const catalogNow = await store.catalog();
        const waiting = matches.filter((m) => m.review === "pending");
        const texts = new Map(
          (
            await db.query(
              "SELECT id, payload FROM stories WHERE id = ANY($1)",
              [waiting.map((m) => m.storyId)],
            )
          ).rows.map((r) => [r.id, JSON.parse(r.payload).text]),
        );
        for (const m of waiting) {
          const cap = catalogNow.find((c) => c.id === m.capId);
          const text = texts.get(m.storyId);
          if (text)
            m.excerpt = excerpt(text, [
              ...(m.hits || []),
              ...(cap ? [cap.capability, ...cap.terms.split(",")] : []),
            ]);
        }
        const feedback = await store.all("feedback");
        const signals = feedback
          .filter((r) => r.id.startsWith("signal:"))
          .map((r) => JSON.parse(r.payload));
        const votes = Object.fromEntries(
          feedback
            .filter((r) => r.id.startsWith("vote:" + role + ":"))
            .map((r) => [r.id.split(":")[2], Number(r.payload)]),
        );
        const available = Object.entries(services).map(
          ([id, [name, fields, help]]) => ({
            id,
            name,
            fields,
            help,
            model: ai.includes(id),
            generates: models.includes(id),
            embeds: embedders.includes(id),
            ticket: ticketSystems.includes(id),
            scans: !ai.includes(id) && id !== "webhook",
            connected: !!conns[id],
            // Every setup of this service, base key first.
            setups: Object.keys(conns)
              .filter((k) => serviceOf(k) === id)
              .sort()
              .map((key) => ({
                key,
                label: setupLabel(key, conns[key]),
                values:
                  role === "admin"
                    ? Object.fromEntries(
                        Object.entries(conns[key]).filter(([k]) => !secret(k)),
                      )
                    : {},
              })),
            values:
              role === "admin"
                ? Object.fromEntries(
                    Object.entries(conns[id] || {}).filter(([k]) => !secret(k)),
                  )
                : {},
          }),
        );
        const history = await store.all(
          "activity",
          "ORDER BY id DESC LIMIT 25",
        );
        const stories = (
          await db.query(
            "SELECT payload FROM stories ORDER BY captured DESC LIMIT 100",
          )
        ).rows.map((r) => {
          const { title, url, source, id } = JSON.parse(r.payload);
          return { title, url, source, id };
        });
        const digestSettings = await store.digestOptions();
        return send({
          role,
          digest: await store.latestDigest(),
          suggestions: role === "admin" ? await store.suggestions() : [],
          evals: role === "admin" ? await store.evals() : [],
          digestSettings:
            role === "admin"
              ? {
                  enabled: digestSettings.enabled,
                  day: digestSettings.day,
                  webhookHost: digestSettings.webhook
                    ? new URL(digestSettings.webhook).hostname
                    : "",
                }
              : null,
          options,
          catalog: await store.catalog(),
          matches,
          signals,
          votes,
          available,
          ticketTargets:
            role === "viewer"
              ? []
              : (await store.ticketTargets()).map((key, _, all) => {
                  const service = serviceOf(key);
                  const several =
                    all.filter((k) => serviceOf(k) === service).length > 1;
                  const label = setupLabel(key, conns[key]);
                  return {
                    id: key,
                    name:
                      services[service][0] +
                      (several && label ? " · " + label : ""),
                  };
                }),
          history,
          stories,
        });
      }
      if (
        req.method !== "POST" ||
        !req.headers["content-type"]?.startsWith("application/json")
      )
        return send({ error: "JSON POST required." }, 405);
      if (
        role !== "admin" &&
        path !== "/api/ask" &&
        !(
          role === "editor" &&
          ["/api/signal", "/api/vote", "/api/review", "/api/ticket"].includes(
            path,
          )
        )
      )
        return send({ error: "This action requires additional access." }, 403);
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        raw += part;
        assert(raw.length <= 50000, "Request too large.");
      }
      const b = JSON.parse(raw || "{}");
      const id = b.id;
      if (path === "/api/options") {
        const opts = await store.options();
        if (b.organization !== undefined) {
          opts.organization = String(b.organization).slice(0, 50);
          assert(/^#[a-f0-9]{6}$/i.test(b.accent), "Invalid accent.");
          opts.accent = b.accent;
        }
        if (b.provider !== undefined) {
          const conns = await store.connections();
          assert(
            b.provider === "rules" ||
              [b.provider, b.reviewer].every(
                (m) => models.includes(m) && conns[m],
              ),
            "Connect both model roles first.",
          );
          assert(
            Number.isInteger(b.hour) && b.hour >= 0 && b.hour < 24,
            "Choose an hour from 0 to 23 UTC.",
          );
          const embedder = b.embedder ?? opts.embedder ?? "off";
          assert(
            embedder === "off" ||
              (embedders.includes(embedder) && conns[embedder]),
            "Connect the embedding provider first.",
          );
          Object.assign(opts, {
            embedder,
            provider: b.provider,
            reviewer: b.provider === "rules" ? "rules" : b.reviewer,
            hour: b.hour,
            enabled: !!b.enabled,
          });
        }
        await store.put("options", opts);
        return send({ ok: true });
      }
      if (path === "/api/catalog") {
        const caps = await store.catalog();
        if (b.remove) {
          await store.put(
            "catalog",
            caps.filter((c) => c.id !== id),
          );
          return send({ ok: true });
        }
        const product = clean(b.product),
          capability = clean(b.capability),
          terms = clean(b.terms, 700);
        assert(
          ["covered", "roadmap", "gap"].includes(b.status),
          "Choose availability.",
        );
        assert(
          !caps.some(
            (c) =>
              c.id !== id &&
              c.product === product &&
              c.capability === capability,
          ),
          "This capability already exists.",
        );
        const newCap = {
          id: caps.some((c) => c.id === id) ? id : randomUUID(),
          product,
          capability,
          terms,
          status: b.status,
        };
        await store.put("catalog", [
          ...caps.filter((c) => c.id !== id),
          newCap,
        ]);
        return send({ ok: true });
      }
      if (path === "/api/connect") {
        assert(validKey(id), "Unknown connector.");
        const conns = await store.connections();
        // { id: "github", add: true } creates the next setup, such as "github:2".
        let key = id;
        if (b.add && conns[id]) {
          assert(!ai.includes(id), "Models have one setup each.");
          key = [2, 3, 4, 5].map((n) => id + ":" + n).find((k) => !conns[k]);
          assert(key, "Each connector has at most " + MAX_SETUPS + " setups.");
        }
        const service = serviceOf(key);
        if (b.remove) {
          const opts = await store.options();
          if ([opts.provider, opts.reviewer, opts.embedder].includes(id))
            throw new Problem(
              "Switch to keyword matching or turn off the prefilter before disconnecting this service.",
            );
          delete conns[key];
          await store.put("connections", conns);
          return send({ message: "Disconnected." });
        }
        const next = { ...(conns[key] || {}) };
        for (const field of services[service][1]) {
          const k = field.replace("?", "");
          if (k !== "OLLAMA_URL" && b.values?.[k]?.trim())
            next[k] = clean(b.values[k], 8000);
        }
        const settings = { ...env, ...next };
        assert(
          !missing(service, settings).length,
          "Missing " + missing(service, settings).join(", "),
        );
        let message;
        if (service === "voyage") {
          await embed(service, settings, ["Connection test"]);
          message = "Embedding model responded.";
        } else if (models.includes(service)) {
          const result = await generate(
            service,
            settings,
            'Return exactly {"ok":true} as JSON.',
            "Connection test",
          );
          assert(result?.ok === true, "Unexpected model reply.");
          message = "Model responded.";
        } else if (service === "webhook") {
          await postPublic(settings.TICKET_WEBHOOK, {
            type: "test",
            title: "Opportunity Map connection test",
            body: "Ignore this test. Real payloads have type opportunity.",
          });
          message = "Test payload delivered.";
        } else {
          const results = await collect(service, settings);
          message =
            "Read " +
            results.length +
            " items." +
            (ticketSources.includes(service) && settings.SCAN === "off"
              ? " Scanning is off; this system only receives issues."
              : "");
        }
        conns[key] = next;
        await store.put("connections", conns);
        return send({ message, key });
      }
      if (path === "/api/run") return send(await store.run());
      if (path === "/api/eval") {
        if (b.start) {
          const { id } = await store.startEval({ size: b.size, reps: b.reps });
          return send({ id, message: "Evaluation started." });
        }
        if (b.export) {
          const size = b.size ?? 20;
          assert(
            Number.isInteger(size) && size >= 1 && size <= 50,
            "Choose 1 to 50 stories.",
          );
          return send(await store.evalData(size));
        }
        return send(await store.evals(id));
      }
      if (path === "/api/suggestions") {
        if (b.generate) return send(await store.suggest());
        await store.decide(id, b.decision, role, b.availability);
        return send({ ok: true });
      }
      if (path === "/api/digest") {
        if (b.generate) {
          const d = await store.digest({ deliver: b.deliver === true });
          return send({
            digest: d,
            message:
              d.delivered === false
                ? "Digest saved. Delivery failed; check News inbox & activity."
                : d.delivered
                  ? "Digest saved and delivered."
                  : "Digest saved.",
          });
        }
        const d = await store.digestOptions();
        assert(
          Number.isInteger(b.day) && b.day >= 0 && b.day <= 6,
          "Choose a weekday.",
        );
        if (b.removeWebhook) d.webhook = "";
        else if (typeof b.webhook === "string" && b.webhook.trim()) {
          const url = clean(b.webhook, 500);
          assert(
            /^https:\/\/[a-z0-9.-]+(\/|$)/i.test(url),
            "Use an HTTPS webhook URL.",
          );
          d.webhook = url;
        }
        Object.assign(d, { enabled: !!b.enabled, day: b.day });
        await store.put("digest", d);
        return send({ ok: true });
      }
      if (path === "/api/review") {
        return send(
          await store.review(b.ids ?? id, b.status, b.note || "", role),
        );
      }
      if (path === "/api/ask") return send(await store.ask(b.question, role));
      if (path === "/api/ticket") {
        const t = await store.ticket(id, b.system, role);
        return send({
          ticket: t,
          message: t.existing
            ? "Already created: " + t.key
            : services[serviceOf(b.system)][0] +
              (t.url ? " issue " + t.key + " created." : " webhook delivered."),
        });
      }
      if (path === "/api/signal") {
        if (b.remove) {
          await db.query("DELETE FROM feedback WHERE id=$1", ["signal:" + id]);
          return send({ ok: true });
        }
        return send({ item: await store.signal(b) });
      }
      if (path === "/api/vote") {
        assert(
          /^[a-f0-9]{24}$/.test(id) && [-1, 0, 1].includes(b.value),
          "Invalid vote.",
        );
        await db.query(
          "INSERT INTO feedback(id,payload) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
          ["vote:" + role + ":" + id, String(b.value)],
        );
        return send({ ok: true });
      }
      return send({ error: "Unknown action." }, 404);
    } catch (e) {
      send({ error: publicError(e) }, e instanceof Problem ? 400 : 502);
    }
  });
  return { server, store };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  assert(
    process.env.DATABASE_URL,
    "Set the managed PostgreSQL connection string.",
  );
  const db = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
  });
  const { server, store } = await createApp(db, process.env);
  const tick = () =>
    store.tick().catch(() => console.error("Schedule check failed."));
  server.listen(Number(process.env.PORT || 3000), "0.0.0.0", tick);
  setInterval(tick, 60000).unref();
}
