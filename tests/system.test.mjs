// Run with npm test. PGlite isolates the database and provider fixtures keep live keys out of the suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../server.mjs";
import { feedRows, publicText, collect, safeURL } from "../lib/connectors.mjs";
import { match, seal, unseal } from "../lib/monitor.mjs";
import { propose, generate } from "../lib/agents.mjs";
const cap = {
  product: "Access",
  capability: "Temporary access",
  status: "roadmap",
  terms: "guest accounts, time limit",
};
const story = {
  title: "Access review",
  text: "Guest accounts stay open for days.",
  url: "https://example.org/story",
};
const random = () => randomBytes(24).toString("hex");
test("RSS, Atom and URL safety", async () => {
  assert.equal(
    feedRows(
      "<rss><channel><item><title>Story</title><link>https://example.org</link><description>News</description></item></channel></rss>",
    )[0].text,
    "News",
  );
  assert.equal(
    feedRows(
      '<feed><entry><title>One</title><link href="https://example.org/atom"/></entry></feed>',
    )[0].url,
    "https://example.org/atom",
  );
  assert.equal(safeURL("javascript:alert(1)"), "");
  await assert.rejects(publicText("https://127.0.0.1/"));
  await assert.rejects(publicText("http://example.org/"));
  assert.throws(() => feedRows("<!DOCTYPE x>"));
});
test("matches use the supplied catalog and keep source evidence", () => {
  assert.equal(match(story, [cap]).length, 1);
  assert.equal(
    match({ ...story, text: "No relevant terms." }, [cap]).length,
    0,
  );
  const key = random(),
    data = seal(cap, key);
  assert.deepEqual(unseal(data, key), cap);
  assert.throws(() => unseal(data, random()));
});
test("provider adapters and reviewer reject unsupported evidence", async () => {
  const e = {
    OPENAI_API_KEY: random(),
    OPENAI_MODEL: "test",
    ANTHROPIC_API_KEY: random(),
    ANTHROPIC_MODEL: "test",
    OLLAMA_URL: "https://example.org",
    OLLAMA_MODEL: "test",
  };
  const adapter = (quote, ok) => async (url) =>
    String(url).includes("openai.com")
      ? {
          output: [
            {
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({
                    application: "Expire accounts",
                    problem: "Guest access",
                    quote,
                  }),
                },
              ],
            },
          ],
        }
      : {
          content: [{ type: "text", text: JSON.stringify({ supported: ok }) }],
        };
  const run = (q, ok) =>
    propose(story, [cap], "openai", "anthropic", e, adapter(q, ok));
  assert.equal((await run(story.text, true)).quote, story.text);
  await assert.rejects(run("This quote is missing", true), /verbatim/);
  await assert.rejects(run(story.text, false), /reviewer/);
  assert.deepEqual(
    await generate("ollama", e, "", "", async () => ({
      message: { content: '{"ok":true}' },
    })),
    { ok: true },
  );
});
test("connector payloads normalize to text and source links", async () => {
  const token = random();
  assert.equal(
    (
      await collect(
        "drive",
        { DRIVE_ACCESS_TOKEN: token, DRIVE_FILE_ID: "sample" },
        async () => "Doc\nText",
      )
    )[0].title,
    "Doc",
  );
  assert.equal(
    (
      await collect(
        "notion",
        { NOTION_TOKEN: token, NOTION_PAGE_ID: "page" },
        async () => ({
          results: [
            {
              type: "paragraph",
              paragraph: { rich_text: [{ plain_text: "Text" }] },
            },
          ],
        }),
      )
    )[0].text,
    "Text",
  );
  assert.equal(
    (
      await collect(
        "slack",
        { SLACK_BOT_TOKEN: token, SLACK_CHANNEL: "channel" },
        async () => ({ ok: true, messages: [{ text: "Note" }] }),
      )
    )[0].text,
    "Note",
  );
  assert.equal(
    (
      await collect(
        "search",
        { SEARCH_QUERY: "topic", BRAVE_SEARCH_API_KEY: token },
        async () => ({
          web: { results: [{ title: "News", description: "Example" }] },
        }),
      )
    )[0].title,
    "News",
  );
});
test("PostgreSQL, access controls, daily scan, review and duplicate handling", async (t) => {
  const mem = new PGlite();
  const db = {
    query: async (sql, args) => {
      const r = await mem.query(sql, args);
      return {
        ...r,
        rowCount: sql.startsWith("SELECT") ? r.rows.length : r.affectedRows,
      };
    },
  };
  const env = {
    APP_SECRET: random(),
    ADMIN_TOKEN: random(),
    EDITOR_TOKEN: random(),
    VIEWER_TOKEN: random(),
  };
  const { server, store } = await createApp(db, env);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    server.close();
    await mem.close();
  });
  const url = "http://127.0.0.1:" + server.address().port;
  const req = (name, data, token = env.ADMIN_TOKEN) =>
    fetch(url + "/api/" + name, {
      method: data ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  assert.equal((await req("workspace", null, "bad")).status, 401);
  assert.equal(
    (await req("login", {})).headers.get("set-cookie").includes("HttpOnly"),
    true,
  );
  assert.equal((await req("catalog", cap, env.EDITOR_TOKEN)).status, 403);
  assert.equal((await req("catalog", cap)).status, 200);
  const old = global.fetch;
  t.after(() => {
    global.fetch = old;
  });
  global.fetch = async (u, ...args) =>
    String(u).startsWith("https://api.github.com/")
      ? Response.json([
          { title: story.title, body: story.text, html_url: story.url },
        ])
      : old(u, ...args);
  const token = random();
  assert.equal(
    (
      await req("connect", {
        id: "github",
        values: { GITHUB_REPO: "demo/news", GITHUB_TOKEN: token },
      })
    ).status,
    200,
  );
  const r = await (await req("run", {})).json();
  assert.equal(r.added, 1, JSON.stringify(r));
  assert.equal((await (await req("run", {})).json()).added, 0);
  const result = await (await req("workspace")).json();
  assert.equal(result.matches.length, 1);
  assert(!JSON.stringify(result).includes(token));
  assert(!JSON.stringify(await store.all("config")).includes(token));
  const id = result.matches[0].id;
  assert.equal(
    (await req("review", { id, status: "accepted" }, env.VIEWER_TOKEN)).status,
    403,
  );
  assert.equal(
    (await req("review", { id, status: "accepted" }, env.EDITOR_TOKEN)).status,
    200,
  );
  assert.equal(
    (await (await req("workspace")).json()).matches[0].review,
    "accepted",
  );
  await req("options", { provider: "rules", hour: 10, enabled: true });
  await store.tick(new Date("2026-01-02T12:00:00Z"));
  await store.tick(new Date("2026-01-02T14:00:00Z"));
  assert.equal((await store.all("jobs")).length, 1);
});
