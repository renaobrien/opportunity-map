import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID, timingSafeEqual, createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { initialize, monitor, publicError, hash } from "./lib/monitor.mjs";
import {
  services,
  secret,
  models,
  collect,
  missing,
  Problem,
  assert,
} from "./lib/connectors.mjs";
import { generate } from "./lib/agents.mjs";
// Serve only the browser assets listed here. Configuration secrets and agent code stay on the server.
const files = {
  "index.html": "text/html",
  "map.css": "text/css",
  "workspace.css": "text/css",
  "workspace.js": "text/javascript",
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
export async function createApp(db, env) {
  assert(
    env.APP_SECRET?.length >= 32 && env.ADMIN_TOKEN?.length >= 24,
    "Set APP_SECRET and ADMIN_TOKEN to different random secrets.",
  );
  assert(env.APP_SECRET !== env.ADMIN_TOKEN, "Use separate secrets.");
  await initialize(db);
  const store = monitor(db, env);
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
      if (!path.startsWith("/api/")) return send({ error: "Not found" }, 404);
      const token = (req.headers.authorization || "").replace(/^Bearer /, "");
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
            model: models.includes(id),
            connected: !!conns[id],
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
        return send({
          role,
          options,
          catalog: await store.catalog(),
          matches,
          signals,
          votes,
          available,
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
        !(
          role === "editor" &&
          ["/api/signal", "/api/vote", "/api/review"].includes(path)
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
          Object.assign(opts, {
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
        assert(Object.hasOwn(services, id), "Unknown connector.");
        const conns = await store.connections();
        if (b.remove) {
          const opts = await store.options();
          if ([opts.provider, opts.reviewer].includes(id))
            throw new Problem(
              "Switch to keyword matching before disconnecting the active model.",
            );
          delete conns[id];
          await store.put("connections", conns);
          return send({ message: "Disconnected." });
        }
        const next = { ...(conns[id] || {}) };
        for (const field of services[id][1]) {
          const k = field.replace("?", "");
          if (k !== "OLLAMA_URL" && b.values?.[k]?.trim())
            next[k] = clean(b.values[k], 8000);
        }
        const settings = { ...env, ...next };
        assert(
          !missing(id, settings).length,
          "Missing " + missing(id, settings).join(", "),
        );
        let message;
        if (models.includes(id)) {
          const result = await generate(
            id,
            settings,
            'Return exactly {"ok":true} as JSON.',
            "Connection test",
          );
          assert(result?.ok === true, "Unexpected model reply.");
          message = "Model responded.";
        } else {
          const results = await collect(id, settings);
          message = "Read " + results.length + " items.";
        }
        conns[id] = next;
        await store.put("connections", conns);
        return send({ message });
      }
      if (path === "/api/run") return send(await store.run());
      if (path === "/api/review") {
        assert(
          ["accepted", "dismissed"].includes(b.status),
          "Select a review status.",
        );
        await db.query("UPDATE matches SET status=$1 WHERE id=$2", [
          b.status,
          id,
        ]);
        await store.log(role + " marked a match " + b.status);
        return send({ ok: true });
      }
      if (path === "/api/signal") {
        if (b.remove) {
          await db.query("DELETE FROM feedback WHERE id=$1", ["signal:" + id]);
          return send({ ok: true });
        }
        assert(
          ["link", "feed", "keyword", "topic"].includes(b.kind),
          "Invalid signal type.",
        );
        const item = {
          id: randomUUID(),
          kind: b.kind,
          value: clean(b.value, 2000),
          note: String(b.note || "").slice(0, 500),
          watch: String(b.watch || "").slice(0, 30),
        };
        if (["link", "feed"].includes(item.kind))
          assert(/^https:\/\//i.test(item.value), "Use an HTTPS URL.");
        await db.query("INSERT INTO feedback(id,payload) VALUES($1,$2)", [
          "signal:" + item.id,
          JSON.stringify(item),
        ]);
        return send({ item });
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
