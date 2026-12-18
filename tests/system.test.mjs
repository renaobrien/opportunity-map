// Run with npm test. PGlite isolates the database and provider fixtures keep live keys out of the suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../server.mjs";
import {
  feedRows,
  publicText,
  collect,
  safeURL,
  scanned,
} from "../lib/connectors.mjs";
import { match, seal, unseal, excerpt } from "../lib/monitor.mjs";
import { propose, generate } from "../lib/agents.mjs";
import { embed, rank, cosine } from "../lib/embed.mjs";
import { assign, canonicalURL } from "../lib/cluster.mjs";
import { facts, narrate, render, payload } from "../lib/digest.mjs";
import { removals, additions, newCapabilities } from "../lib/suggest.mjs";
import { buildCases, sample, metrics, runEval } from "../lib/evals.mjs";
import {
  keywordRank,
  retrieve,
  distinct,
  askFacts,
  answer as askAnswer,
} from "../lib/ask.mjs";
import {
  readTickets,
  createTicket,
  ticketContent,
  adfText,
  adfDoc,
} from "../lib/tickets.mjs";
import {
  sourceHosts,
  feedLinks,
  discoverFeed,
  staleSignals,
  queries,
} from "../lib/discover.mjs";
const cap = {
  id: "cap-1",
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
test("review excerpts center on the matched phrase", () => {
  const text = "a ".repeat(600) + "Guest accounts linger. " + "b ".repeat(600);
  const x = excerpt(text, ["guest accounts"], 200);
  assert(x.startsWith("…") && x.endsWith("…"));
  assert(x.includes("Guest accounts linger"));
  assert(x.length <= 202);
  assert.equal(excerpt("short text", ["none"]), "short text");
  assert(excerpt(text, ["absent"], 50).startsWith("a a"));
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
  const second = { ...cap, id: "cap-2", capability: "Session limits" };
  const sent = [];
  const adapter = (quotes, verdicts) => async (url, headers, body) => {
    sent.push(body);
    return String(url).includes("openai.com")
      ? {
          output: [
            {
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({
                    opportunities: quotes.map(([id, quote]) => ({
                      capability_id: id,
                      application: "Expire accounts",
                      problem: "Guest access",
                      buyer: "",
                      quote,
                    })),
                  }),
                },
              ],
            },
          ],
        }
      : {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                verdicts: verdicts.map((ok, index) => ({
                  index,
                  supported: ok,
                  strength: 4,
                  reason: "Direct need",
                })),
              }),
            },
          ],
        };
  };
  const examples = [
    { capability_id: "cap-1", verdict: "dismissed", note: "Not a buyer" },
  ];
  const run = (quotes, verdicts) =>
    propose(
      story,
      [cap, second],
      "openai",
      "anthropic",
      e,
      adapter(quotes, verdicts),
      examples,
    );
  const both = await run(
    [
      ["cap-1", story.text],
      ["cap-2", "Guest accounts"],
    ],
    [true, true],
  );
  assert.deepEqual(
    both.map((d) => [d.capId, d.score]),
    [
      ["cap-1", 4],
      ["cap-2", 4],
    ],
  );
  assert.equal(sent[0].text.format.type, "json_schema");
  assert.equal(sent[1].output_config.format.type, "json_schema");
  assert.deepEqual(JSON.parse(sent[0].input[0].content).examples, examples);
  // The catalog leads the OpenAI input so repeated calls share a cacheable prefix.
  assert.match(sent[0].input[0].content, /^\{"catalog":/);
  assert.deepEqual(sent[1].system[0].cache_control, { type: "ephemeral" });
  sent.length = 0;
  await generate("anthropic", e, "Sys", { source: 1 }, adapter([], []), null, {
    catalog: [2],
  });
  const [stable, varying] = sent[0].messages[0].content;
  assert.equal(stable.text, '{"catalog":[2]}');
  assert.deepEqual(stable.cache_control, { type: "ephemeral" });
  assert.equal(varying.text, '{"source":1}');
  assert.equal(varying.cache_control, undefined);
  sent.length = 0;
  const partial = await run(
    [
      ["cap-1", "This quote is missing"],
      ["cap-2", story.text],
      ["unknown", story.text],
    ],
    [true],
  );
  assert.deepEqual(
    partial.map((d) => d.capId),
    ["cap-2"],
  );
  await assert.rejects(
    run([["cap-1", "This quote is missing"]], [true]),
    /No evidence/,
  );
  await assert.rejects(run([["cap-1", story.text]], [false]), /reviewer/);
  assert.deepEqual(
    await generate("ollama", e, "", "", async () => ({
      message: { content: '{"ok":true}' },
    })),
    { ok: true },
  );
});
test("embedding adapters and semantic ranking", async () => {
  const e = {
    OPENAI_API_KEY: random(),
    VOYAGE_API_KEY: random(),
    VOYAGE_MODEL: "test",
    OLLAMA_URL: "https://example.org",
    OLLAMA_MODEL: "test",
  };
  const sent = [];
  const adapter = async (url, headers, body) => {
    sent.push([String(url), body]);
    const vectors = body.input.map((t, i) => [i + 1, 0]);
    return String(url).includes("/api/embed")
      ? { embeddings: vectors }
      : {
          data: vectors
            .map((embedding, index) => ({ embedding, index }))
            .reverse(),
        };
  };
  for (const p of ["openai", "voyage", "ollama"])
    assert.deepEqual(await embed(p, e, ["a", "b"], "query", adapter), [
      [1, 0],
      [2, 0],
    ]);
  assert.equal(sent[0][1].model, "text-embedding-3-small");
  assert.equal(sent[1][1].input_type, "query");
  assert.equal(
    (await embed("openai", e, Array(100).fill("x"), "document", adapter))
      .length,
    100,
  );
  await assert.rejects(
    embed("openai", e, ["a"], "query", async () => ({ data: [] })),
    /no usable vectors/,
  );
  assert.equal(cosine([1, 0], [0, 1]), 0);
  const caps = [
    { id: "a", product: "P", capability: "Access", terms: "guest" },
    { id: "b", product: "P", capability: "Billing", terms: "invoice" },
  ];
  const stories = [
    { title: "Invoices late", text: "billing" },
    { title: "Contractor logins", text: "access" },
  ];
  const ranked = await rank(
    stories,
    caps,
    async (kind, texts) =>
      texts.map((t) =>
        /Access|access/.test(t)
          ? [1, 0.1]
          : /Billing|billing/.test(t)
            ? [0.1, 1]
            : [0, 0],
      ),
    1,
  );
  assert.deepEqual(
    ranked.map((r) => [r.story.title, r.caps[0].cap.id, r.caps.length]),
    [
      ["Invoices late", "b", 1],
      ["Contractor logins", "a", 1],
    ],
  );
});
test("clustering groups reports of the same event", async () => {
  assert.equal(
    canonicalURL("https://www.Example.org/a/?utm_source=x&id=2#top"),
    "example.org/a?id=2",
  );
  const members = [
    {
      id: "s1",
      cluster: "s1",
      title: "Acme launches passkey login for enterprise accounts",
      url: "https://acme.example/blog/passkeys",
      text: "",
    },
  ];
  const result = await assign(
    [
      {
        id: "s2",
        title: "Acme launches passkey login for all enterprise accounts today",
        url: "https://news.example/acme-passkeys",
        text: "",
      },
      {
        id: "s3",
        title: "Weather delays shipping",
        url: "https://acme.example/blog/passkeys?utm_medium=rss",
        text: "",
      },
      {
        id: "s4",
        title: "Unrelated pricing change for storage plans",
        url: "https://other.example/pricing",
        text: "",
      },
      {
        id: "s5",
        title: "Storage plans see unrelated pricing change",
        url: "",
        text: "",
      },
    ],
    members,
  );
  assert.deepEqual(
    result.map((r) => [r.id, r.cluster, r.reason]),
    [
      ["s2", "s1", "title"],
      ["s3", "s1", "url"],
      ["s4", "s4", ""],
      ["s5", "s4", "title"],
    ],
  );
  const byMeaning = await assign(
    [{ id: "b", title: "Different words", url: "", text: "x" }],
    [{ id: "a", cluster: "a", title: "Other phrasing", url: "", text: "y" }],
    { vectors: async (texts) => texts.map(() => [1, 0]) },
  );
  assert.equal(byMeaning[0].cluster, "a");
});
test("weekly digest numbers, citations and formats", async () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const catalog = [
    { id: "a", product: "P", capability: "Access", status: "roadmap" },
    { id: "b", product: "P", capability: "Billing", status: "covered" },
  ];
  const m = (id, capId, date, extra = {}) => ({
    id,
    capId,
    storyId: id,
    product: "P",
    capability: capId === "a" ? "Access" : "Billing",
    status: capId === "a" ? "roadmap" : "covered",
    application: "App " + id,
    source: "RSS or Atom",
    url: "https://example.org/" + id,
    date,
    review: "accepted",
    ...extra,
  });
  const f = facts(
    [
      m("m1", "a", "2026-12-17", { score: 5, also: [{}, {}] }),
      m("m2", "a", "2026-12-16", { clusterId: "m1" }),
      m("m3", "a", "2026-12-15", { score: 2 }),
      m("m4", "b", "2026-12-05"),
      m("m5", "b", "2026-12-17", { review: "pending", score: 4 }),
      m("m6", "b", "2026-12-17", { review: "dismissed" }),
    ],
    catalog,
    12,
    now,
  );
  assert.deepEqual(f.counts, {
    stories_collected: 12,
    accepted_events: 2,
    reports: 4,
    awaiting_review: 1,
  });
  assert.deepEqual(
    f.top.map((r) => [r.id, r.mentions, r.previous_period]),
    [["a", 2, 0]],
  );
  assert.deepEqual(
    f.unbuilt.map((r) => r.id),
    ["a"],
  );
  assert.equal(f.strongest[0].id, "m1");
  assert.equal(f.waiting[0].id, "m5");
  const e = { OPENAI_API_KEY: random(), OPENAI_MODEL: "test" };
  const n = await narrate(f, "openai", e, async () => ({
    output: [
      {
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              headline: "Access demand **rises**",
              summary: "Three events. See https://evil.example now.",
              highlights: [
                { text: "Access is rising.", match_ids: ["m1", "nope"] },
                { text: "Invented claim.", match_ids: ["nope"] },
              ],
            }),
          },
        ],
      },
    ],
  }));
  assert.equal(n.headline, "Access demand rises");
  assert(!n.summary.includes("evil.example"));
  assert.deepEqual(n.highlights, [
    { text: "Access is rising.", match_ids: ["m1"] },
  ]);
  assert.equal(await narrate(f, "rules", e), null);
  const d = { id: "2026-12-18", facts: f, narrative: n };
  const text = render(d);
  assert(
    text.includes("Access is rising. (<https://example.org/m1|RSS or Atom>)"),
  );
  assert(text.includes("P / Access: 2 (+2 vs prior week) · on roadmap"));
  assert.deepEqual(
    Object.keys(payload("https://hooks.slack.com/services/x", d)),
    ["text"],
  );
  const discord = payload("https://discord.com/api/webhooks/x", d).content;
  assert(discord.includes("[RSS or Atom](<https://example.org/m1>)"));
  assert(discord.startsWith("**Access demand rises**"));
  assert(payload("https://example.org/hook", d).digest);
});
test("catalog suggestions are checked against evidence", async () => {
  const cap = {
    id: "a",
    product: "P",
    capability: "Access",
    terms: "guest accounts, audit",
  };
  const m = (id, review, hits) => ({
    id,
    capId: "a",
    review,
    reason: "Matched terms · " + hits.join(", "),
  });
  assert.deepEqual(
    removals(
      [
        m("1", "dismissed", ["audit"]),
        m("2", "dismissed", ["audit", "guest accounts"]),
        { ...m("3", "dismissed", []), hits: ["audit"] },
        m("4", "accepted", ["guest accounts"]),
      ],
      [cap],
    ).map((r) => [r.term, r.evidence.length]),
    [["audit", 3]],
  );
  const e = { OPENAI_API_KEY: random(), OPENAI_MODEL: "test" };
  const reply = (data) => async () => ({
    output: [
      { content: [{ type: "output_text", text: JSON.stringify(data) }] },
    ],
  });
  const added = await additions(
    cap,
    [
      {
        id: "x",
        title: "Contractors keep access",
        quote: "",
        text: "Former contractors keep access after offboarding.",
      },
    ],
    ["Offboarding survey results", "offboarding party", "unrelated"],
    "openai",
    e,
    reply({
      phrases: [
        { phrase: "former contractors", reason: "Specific" },
        { phrase: "Guest Accounts", reason: "Already present" },
        { phrase: "made up phrase", reason: "Not in text" },
        { phrase: "offboarding", reason: "Also in dismissed" },
      ],
    }),
  );
  assert.deepEqual(
    added.map((a) => [a.term, a.evidence]),
    [["former contractors", ["x"]]],
  );
  assert.deepEqual(await additions(cap, [{}], [], "rules", e), []);
  const stories = [
    {
      id: "s1",
      cluster: "s1",
      title: "Usage-based pricing confuses buyers",
      text: "",
    },
    {
      id: "s2",
      cluster: "s1",
      title: "Second report",
      text: "usage-based pricing",
    },
    {
      id: "s3",
      cluster: "s3",
      title: "Buyers want usage-based pricing caps",
      text: "",
    },
  ];
  const ask = (ids) =>
    newCapabilities(
      [cap],
      stories,
      "openai",
      e,
      reply({
        capabilities: [
          {
            product: "Billing",
            capability: "Usage pricing",
            terms: ["usage-based pricing", "invented"],
            story_ids: ids,
            reason: "Recurs",
          },
          {
            product: "P",
            capability: "access",
            terms: ["usage-based pricing"],
            story_ids: ["s1", "s3"],
            reason: "Duplicate",
          },
        ],
      }),
    );
  assert.deepEqual(
    (await ask(["s1", "s3", "bogus"])).map((c) => [
      c.capability,
      c.term,
      c.evidence,
    ]),
    [["Usage pricing", "usage-based pricing", ["s1", "s3"]]],
  );
  assert.deepEqual(await ask(["s1", "s2"]), []);
});
test("source discovery suggests feeds, searches and removals", async () => {
  const m = (id, url, extra = {}) => ({ id, url, storyId: id, ...extra });
  const hosts = sourceHosts(
    [
      m("1", "https://www.vendor.example/a"),
      m("2", "https://vendor.example/b"),
      m("3", "https://github.com/x/y/issues/1"),
      m("4", "https://github.com/x/y/issues/2"),
      m("5", "https://known.example/a"),
      m("6", "https://known.example/b"),
      m("7", "https://once.example/a", {
        also: [{ url: "https://vendor.example/c" }],
      }),
    ],
    new Set(["known.example"]),
  );
  assert.deepEqual(
    hosts.map((h) => [h.host, h.events]),
    [["vendor.example", 3]],
  );
  assert.deepEqual(
    feedLinks(
      '<link rel="alternate" type="application/rss+xml" href="/blog/feed?a=1&amp;b=2"><link rel="stylesheet" href="x.css">',
      "https://vendor.example/",
    ),
    ["https://vendor.example/blog/feed?a=1&b=2"],
  );
  const rss =
    "<rss><channel><item><title>T</title><link>https://vendor.example/t</link><description>D</description></item></channel></rss>";
  const pages = {
    "https://vendor.example/":
      '<link rel="alternate" type="application/atom+xml" href="https://evil.example/feed">',
    "https://vendor.example/rss": rss,
  };
  const fetchText = async (u) => {
    if (!(u in pages)) throw new Error("404");
    return pages[u];
  };
  assert.deepEqual(await discoverFeed("vendor.example", fetchText), {
    url: "https://vendor.example/rss",
    items: 1,
  });
  assert.equal(await discoverFeed("none.example", fetchText), null);
  const signals = [
    { id: "f", kind: "feed", value: "https://noisy.example/feed" },
    { id: "g", kind: "feed", value: "https://good.example/feed" },
    { id: "k", kind: "keyword", value: "guest access" },
  ];
  const stories = [
    ...Array.from({ length: 15 }, (_, i) => ({ id: "n" + i, signal: "f" })),
    ...Array.from({ length: 15 }, (_, i) => ({ id: "g" + i, signal: "g" })),
  ];
  const stale = (search) =>
    staleSignals(signals, stories, [{ storyId: "g3" }], search).map(
      (s) => s.signal.id,
    );
  assert.deepEqual(stale(false), ["f", "k"]);
  assert.deepEqual(stale(true), ["f"]);
  const cap = {
    id: "a",
    product: "P",
    capability: "Guest access",
    terms: "guest accounts",
  };
  const evidence = [
    { id: "x", title: "Contractors keep guest accounts", quote: "" },
    { id: "y", title: "Partner portals leak", quote: "external partners" },
  ];
  const e = { OPENAI_API_KEY: random(), OPENAI_MODEL: "test" };
  const found = await queries(
    [{ cap, evidence }],
    ["guest access"],
    "openai",
    e,
    async () => ({
      output: [
        {
          content: [
            {
              type: "output_text",
              text: JSON.stringify({
                queries: [
                  {
                    query: "contractor guest accounts",
                    capability_id: "a",
                    reason: "Fits",
                  },
                  {
                    query: "Guest Access",
                    capability_id: "a",
                    reason: "Existing",
                  },
                  {
                    query: "quarterly earnings",
                    capability_id: "a",
                    reason: "Off topic",
                  },
                  {
                    query: "partner portal external partners",
                    capability_id: "zz",
                    reason: "Bad id",
                  },
                  { query: "single", capability_id: "a", reason: "Too short" },
                ],
              }),
            },
          ],
        },
      ],
    }),
  );
  assert.deepEqual(
    found.map((q) => [q.type, q.term, q.evidence]),
    [["add_query", "contractor guest accounts", ["x", "y"]]],
  );
  assert.deepEqual(await queries([{ cap, evidence }], [], "rules", e), []);
});
test("ticket systems read issues and create them from accepted matches", async () => {
  const seen = [];
  const reply = (r) => async (url, headers, body) => {
    seen.push({ url, headers, body });
    return typeof r === "function" ? r(url, body) : r;
  };
  const linear = {
    LINEAR_TEAM: "eng",
    LINEAR_API_KEY: "lin_api_x",
  };
  const issues = await readTickets(
    "linear",
    linear,
    reply({
      data: {
        issues: {
          nodes: [
            {
              title: "Guest access",
              description: "Customers ask",
              url: "https://linear.app/x/ENG-1",
            },
          ],
        },
      },
    }),
  );
  assert.equal(issues[0].text, "Customers ask");
  assert.equal(seen[0].headers.Authorization, "lin_api_x");
  assert.equal(seen[0].body.variables.key, "ENG");
  await assert.rejects(
    readTickets("linear", linear, reply({ errors: [{ message: "Bad key" }] })),
    /Linear: Bad key/,
  );
  await assert.rejects(
    readTickets(
      "jira",
      { JIRA_SITE: "evil.example", JIRA_PROJECT: "OPS" },
      reply({}),
    ),
    /Jira Cloud site/,
  );
  const jira = {
    JIRA_SITE: "Acme.atlassian.net",
    JIRA_PROJECT: "OPS",
    JIRA_EMAIL: "a@b.c",
    JIRA_API_TOKEN: "t",
  };
  const ji = await readTickets(
    "jira",
    jira,
    reply({
      issues: [
        {
          key: "OPS-7",
          fields: {
            summary: "Temporary passes",
            description: adfDoc("Line one\nSee https://example.org/x"),
          },
        },
      ],
    }),
  );
  assert.equal(ji[0].url, "https://acme.atlassian.net/browse/OPS-7");
  assert.equal(ji[0].text, "Line one\nSee https://example.org/x\n");
  assert.match(seen.at(-1).url, /search\/jql\?.*project%20%3D%20%22OPS%22/);
  assert.match(seen.at(-1).headers.Authorization, /^Basic /);
  assert.equal(adfText({ type: "doc", content: [] }), "");
  const m = {
    id: "m1",
    product: "Access",
    capability: "Temporary access",
    application: "Expiring guest passes",
    problem: "Access outlives contracts",
    quote: "Accounts stay open",
    url: "https://example.org/a",
    source: "RSS or Atom",
    also: [{ source: "Brave Search", url: "https://example.org/b" }],
    reviewNote: "Clear need",
  };
  const c = ticketContent(m);
  assert.equal(c.title, "Temporary access: Expiring guest passes");
  assert.match(c.body, /Evidence: “Accounts stay open”/);
  assert.match(
    c.body,
    /Also reported by Brave Search: https:\/\/example.org\/b/,
  );
  assert.match(c.body, /Review note: Clear need/);
  const made = await createTicket(
    "linear",
    linear,
    m,
    reply((url, body) =>
      body.query.startsWith("query")
        ? { data: { teams: { nodes: [{ id: "team-1" }] } } }
        : {
            data: {
              issueCreate: {
                success: true,
                issue: {
                  identifier: "ENG-9",
                  url: "https://linear.app/x/ENG-9",
                },
              },
            },
          },
    ),
  );
  assert.deepEqual(made, { key: "ENG-9", url: "https://linear.app/x/ENG-9" });
  assert.equal(seen.at(-1).body.variables.input.teamId, "team-1");
  const jm = await createTicket("jira", jira, m, reply({ key: "OPS-8" }));
  assert.equal(jm.url, "https://acme.atlassian.net/browse/OPS-8");
  const fields = seen.at(-1).body.fields;
  assert.equal(fields.issuetype.name, "Task");
  assert.equal(fields.project.key, "OPS");
  assert(
    JSON.stringify(fields.description).includes(
      '"marks":[{"type":"link","attrs":{"href":"https://example.org/a"}}]',
    ),
  );
  const am = await createTicket(
    "asana",
    { ASANA_PROJECT: "123", ASANA_TOKEN: "t" },
    m,
    reply({
      data: { gid: "55", permalink_url: "https://app.asana.com/0/123/55" },
    }),
  );
  assert.equal(am.key, "Task 55");
  assert.deepEqual(seen.at(-1).body.data.projects, ["123"]);
  await assert.rejects(
    createTicket("github", { GITHUB_REPO: "a/b" }, m, reply({})),
    /GitHub token/,
  );
  const gm = await createTicket(
    "github",
    { GITHUB_REPO: "a/b", GITHUB_TOKEN: "t" },
    m,
    reply({ number: 4, html_url: "https://github.com/a/b/issues/4" }),
  );
  assert.equal(gm.key, "#4");
  let posted;
  const wm = await createTicket(
    "webhook",
    { TICKET_WEBHOOK: "https://hooks.example/x" },
    m,
    undefined,
    async (url, body) => (posted = { url, body }),
  );
  assert.deepEqual(wm, { key: "Sent", url: "" });
  assert.equal(scanned("linear", { SCAN: "off" }), false);
  assert.equal(scanned("github", {}), true);
  assert.equal(scanned("webhook", {}), false);
  assert.equal(scanned("openai", {}), false);
  assert.equal(posted.body.type, "opportunity");
  assert.equal(posted.body.match.quote, "Accounts stay open");
});
test("ask the map retrieves evidence and keeps only valid citations", async () => {
  const m = (id, extra) => ({
    id,
    capId: "a",
    product: "Access",
    capability: "Temporary access",
    status: "roadmap",
    date: "2026-12-10",
    ...extra,
  });
  const pool = [
    m("1", {
      application: "Expire contractor accounts",
      quote: "Contractors keep logins",
    }),
    m("2", {
      application: "Badge printing",
      quote: "Visitors need badges",
      date: "2026-12-12",
    }),
    m("3", {
      application: "Contractor offboarding",
      quote: "Offboarding is manual",
      clusterId: "c",
    }),
    m("4", {
      application: "Same event again",
      quote: "Offboarding is manual",
      clusterId: "c",
    }),
  ];
  assert.equal(distinct(pool).length, 3);
  assert.deepEqual(
    keywordRank("Which contractors?", distinct(pool)).map((r) => r.m.id),
    ["1", "3", "2"],
  );
  assert.equal(keywordRank("zzz", distinct(pool))[0].m.id, "2");
  const vectors = async (kind, texts) =>
    texts.map((t) =>
      /badge/i.test(t) ? [1, 0] : kind === "query" ? [1, 0.1] : [0, 1],
    );
  const found = await retrieve("Who needs visitor passes?", pool, vectors, 2);
  assert.equal(found.mode, "meaning");
  assert.equal(found.evidence[0].id, "2");
  const f = askFacts(
    pool.map((x) => ({ ...x, review: "accepted" })),
    [
      {
        id: "a",
        product: "Access",
        capability: "Temporary access",
        status: "roadmap",
        terms: "",
      },
    ],
    Date.parse("2026-12-18T00:00:00Z"),
  );
  assert.deepEqual(f.capabilities[0].last_30_days, 3);
  assert.equal(f.accepted_events, 3);
  const e = { OPENAI_API_KEY: random(), OPENAI_MODEL: "test" };
  const reply = (data) => async () => ({
    output: [
      { content: [{ type: "output_text", text: JSON.stringify(data) }] },
    ],
  });
  const ok = await askAnswer(
    "q",
    pool,
    f,
    "openai",
    e,
    reply({
      enough_evidence: true,
      answer: "**Yes** see https://x.example",
      points: [
        { text: "Real", match_ids: ["1", "1", "nope"] },
        { text: "Fake", match_ids: ["nope"] },
      ],
    }),
  );
  assert.equal(ok.answer, "Yes see");
  assert.deepEqual(ok.points, [{ text: "Real", match_ids: ["1"] }]);
  const none = await askAnswer(
    "q",
    pool,
    f,
    "openai",
    e,
    reply({
      enough_evidence: false,
      answer: "No evidence on pricing.",
      points: [],
    }),
  );
  assert.equal(none.answer, "No evidence on pricing.");
  assert.equal(none.withheld, undefined);
  assert.equal(await askAnswer("q", pool, f, "rules", e), null);
});
test("prompt evals score against review decisions without leaking them", async () => {
  const catalog = [
    {
      id: "a",
      product: "P",
      capability: "Access",
      terms: "guest",
      status: "gap",
    },
    {
      id: "b",
      product: "P",
      capability: "Billing",
      terms: "invoice",
      status: "gap",
    },
  ];
  const rm = (storyId, capId, review, text, extra = {}) => ({
    id: storyId + capId,
    storyId,
    capId,
    review,
    quote: "Quote from " + storyId,
    product: "P",
    capability: capId,
    application: "App",
    story: { id: storyId, title: "Story " + storyId, text, url: "" },
    ...extra,
  });
  const reviewed = [
    rm("s1", "a", "accepted", "Guest accounts stay open."),
    rm("s2", "a", "dismissed", "Guest wifi passwords rotate."),
    rm("s3", "b", "accepted", "Invoices arrive late every month."),
    rm("s4", "b", "dismissed", "Invoice templates get a new font."),
    rm("s5", "a", "accepted", "Contractors keep access."),
    rm("s5", "b", "dismissed", "Contractors keep access."),
    rm("s6", "a", "accepted", "", {}),
  ];
  const cases = buildCases(reviewed, catalog);
  assert.equal(cases.length, 5);
  assert.deepEqual(cases.find((c) => c.id === "s5").labels, {
    a: true,
    b: false,
  });
  assert.deepEqual(
    sample(cases, 4).map((c) => Object.values(c.labels).some(Boolean)),
    [true, false, true, false],
  );
  assert.deepEqual(sample(cases, 3), sample(cases, 3));
  const seen = [];
  const e = { OPENAI_API_KEY: random(), OPENAI_MODEL: "test" };
  // Proposes "a" for every story; fails outright on s3 to exercise error handling.
  const call = async (url, headers, body) => {
    const input = JSON.parse(body.input[0].content);
    if (input.source.text.startsWith("Invoices"))
      throw new Error("socket hang up");
    const text = input.proposals
      ? {
          verdicts: input.proposals.map((p) => ({
            index: p.index,
            supported: true,
            strength: 3,
            reason: "ok",
          })),
        }
      : (seen.push([input.source.text, input.examples.map((x) => x.quote)]),
        {
          opportunities: [
            {
              capability_id: "a",
              application: "x",
              problem: "y",
              buyer: "",
              quote: input.source.text.slice(0, 10),
            },
          ],
        });
    return {
      output: [
        { content: [{ type: "output_text", text: JSON.stringify(text) }] },
      ],
    };
  };
  const result = await runEval({
    cases,
    catalog,
    reviewed: reviewed.map(({ story, ...m }) => m),
    provider: "openai",
    reviewer: "openai",
    env: e,
    reps: 2,
    call,
  });
  for (const [text, quotes] of seen) {
    const own = reviewed
      .filter((r) => r.story.text === text)
      .map((r) => r.quote);
    assert(
      !quotes.some((q) => own.includes(q)),
      "examples leaked the case under test",
    );
  }
  assert.equal(result.metrics.errors, 2);
  assert.deepEqual(
    [
      result.metrics.tp,
      result.metrics.fp,
      result.metrics.tn,
      result.metrics.fn,
    ],
    [4, 2, 4, 0],
  );
  assert.equal(result.metrics.precision, 0.667);
  assert.equal(result.reps.count, 2);
  assert.equal(result.baselines.always_match.precision, 0.5);
  assert.deepEqual(
    metrics([{ label: true, predicted: false, error: "x" }]).pairs,
    0,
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
  const sitePages = {
    "https://vendor.example/":
      '<link rel="alternate" type="application/rss+xml" href="/news.xml">',
    "https://vendor.example/news.xml":
      "<rss><channel><item><title>T</title><link>https://vendor.example/t</link><description>D</description></item></channel></rss>",
  };
  const { server, store } = await createApp(db, env, {
    fetchText: async (u) => {
      if (!(u in sitePages)) throw new Error("Not found");
      return sitePages[u];
    },
  });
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
  // Every script the page loads must be on the server's list of browser assets.
  const page = await (await fetch(url + "/")).text();
  for (const [, src] of page.matchAll(/<script src="([^"]+)">/g)) {
    const r = await fetch(url + "/" + src);
    assert.equal(r.status, 200, src);
    assert.match(r.headers.get("content-type"), /javascript/);
  }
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
  const issues = [
    { title: story.title, body: story.text, html_url: story.url },
  ];
  const calls = { embed: 0, model: 0 };
  // Related stories point near the capability but differ from each other; earnings is orthogonal.
  const vector = (t) =>
    /earnings/i.test(t)
      ? [0, 0, 1]
      : /Related terms/.test(t)
        ? [1, 0, 0]
        : /contractor/i.test(t)
          ? [0.6, 0.8, 0]
          : /Guest passes/.test(t)
            ? [0.6, -0.8, 0]
            : [0.8, 0, 0.6];
  global.fetch = async (u, init = {}) => {
    const url = String(u),
      body = init.body ? JSON.parse(init.body) : {};
    if (url.startsWith("https://api.github.com/")) return Response.json(issues);
    if (url === "https://api.openai.com/v1/embeddings") {
      calls.embed += body.input.length;
      return Response.json({
        data: body.input.map((t, index) => ({ embedding: vector(t), index })),
      });
    }
    if (url === "https://api.openai.com/v1/responses") {
      calls.model++;
      const input = JSON.parse(body.input[0].content);
      const reply = input.capability
        ? {
            phrases: [
              { phrase: "contracts end", reason: "Specific" },
              { phrase: "never in the text", reason: "Invented" },
            ],
          }
        : input.stories
          ? {
              capabilities: [
                {
                  product: "Billing",
                  capability: "Usage pricing",
                  terms: ["usage-based pricing"],
                  story_ids: input.stories
                    .filter((st) => /usage-based/i.test(st.title))
                    .map((st) => st.id),
                  reason: "Recurs across buyers",
                },
              ],
            }
          : input.question
            ? {
                enough_evidence: true,
                answer:
                  "Teams want contractor access to expire. https://evil.example",
                points: [
                  {
                    text: "Contractors keep access",
                    match_ids: /uncited/.test(input.question)
                      ? ["bogus"]
                      : [input.matches[0].id, "bogus"],
                  },
                ],
              }
            : input.period
              ? {
                  headline: "Access demand this week",
                  summary: "One accepted event.",
                  highlights: input.matches.map((m) => ({
                    text: "Evidence for " + m.capability,
                    match_ids: [m.id],
                  })),
                }
              : !input.source
                ? { ok: true }
                : input.proposals
                  ? {
                      verdicts: input.proposals.map((p) => ({
                        index: p.index,
                        supported: true,
                        strength: 3,
                        reason: "Direct need",
                      })),
                    }
                  : {
                      opportunities: [
                        {
                          capability_id: input.catalog[0].id,
                          application: "Revoke contractor access",
                          problem: "Access outlives contracts",
                          buyer: "",
                          quote: input.source.text.slice(0, 30),
                        },
                      ],
                    };
      return Response.json({
        output: [
          { content: [{ type: "output_text", text: JSON.stringify(reply) }] },
        ],
      });
    }
    return old(u, init);
  };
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
  assert(result.matches[0].excerpt.length > 0);
  assert.equal(
    (await req("review", { id, status: "accepted" }, env.VIEWER_TOKEN)).status,
    403,
  );
  assert.equal(
    (
      await req(
        "review",
        { id, status: "accepted", note: "Clear buyer need" },
        env.EDITOR_TOKEN,
      )
    ).status,
    200,
  );
  assert.equal((await store.examples([]))[0].note, "Clear buyer need");
  const rpc = (method, params, token = env.VIEWER_TOKEN, extra = {}) =>
    fetch(url + "/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...extra,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const call = async (name, args = {}, token) =>
    (await (await rpc("tools/call", { name, arguments: args }, token)).json())
      .result;
  assert.equal((await rpc("tools/list", {}, "bad")).status, 401);
  assert.equal(
    (
      await rpc("tools/list", {}, env.VIEWER_TOKEN, {
        Origin: "https://evil.example",
      })
    ).status,
    403,
  );
  const init = await (
    await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} })
  ).json();
  assert.equal(init.result.protocolVersion, "2025-06-18");
  const names = (t) =>
    rpc("tools/list", {}, t)
      .then((r) => r.json())
      .then((r) => r.result.tools.map((x) => x.name));
  assert(!(await names(env.VIEWER_TOKEN)).includes("review_match"));
  assert((await names(env.ADMIN_TOKEN)).includes("run_scan"));
  const top = JSON.parse(
    (await call("top_capabilities", { days: 7 })).content[0].text,
  );
  assert.equal(top[0].mentions, 1);
  const found = JSON.parse(
    (await call("search_opportunities", { query: "access" })).content[0].text,
  );
  assert.equal(found[0].id, id);
  const evidence = JSON.parse(
    (await call("get_evidence", { id })).content[0].text,
  );
  assert.equal(evidence.review_note, "Clear buyer need");
  assert(evidence.source_excerpt.includes("Guest accounts"));
  assert.equal(
    (await call("review_match", { id, status: "dismissed" })).isError,
    true,
  );
  assert.equal((await call("top_capabilities", { days: 0 })).isError, true);
  assert.equal(
    (await (await req("workspace")).json()).matches[0].review,
    "accepted",
  );
  // Ticket systems: Linear as a destination only, then an issue from the accepted match.
  const beforeLinear = global.fetch;
  let linearCalls = 0;
  global.fetch = async (u, init = {}) => {
    if (String(u) !== "https://api.linear.app/graphql")
      return beforeLinear(u, init);
    linearCalls++;
    const q = JSON.parse(init.body).query;
    return Response.json(
      q.includes("issues(")
        ? { data: { issues: { nodes: [] } } }
        : q.includes("teams(")
          ? { data: { teams: { nodes: [{ id: "team-1" }] } } }
          : {
              data: {
                issueCreate: {
                  success: true,
                  issue: {
                    identifier: "ENG-9",
                    url: "https://linear.app/acme/issue/ENG-9",
                  },
                },
              },
            },
    );
  };
  const linkedUp = await (
    await req("connect", {
      id: "linear",
      values: {
        LINEAR_TEAM: "ENG",
        LINEAR_API_KEY: "lin_api_" + random(),
        SCAN: "off",
      },
    })
  ).json();
  assert.match(linkedUp.message, /Scanning is off/);
  const wsTickets = await (await req("workspace")).json();
  assert.deepEqual(
    wsTickets.ticketTargets.map((t) => t.id),
    ["github", "linear"],
  );
  assert(!JSON.stringify(wsTickets).includes("lin_api_"));
  assert.deepEqual(
    (await (await req("workspace", null, env.VIEWER_TOKEN)).json())
      .ticketTargets,
    [],
  );
  assert.equal(
    (await req("ticket", { id, system: "linear" }, env.VIEWER_TOKEN)).status,
    403,
  );
  assert.match(
    (await (await req("ticket", { id, system: "jira" })).json()).error,
    /Connect Jira/,
  );
  const created = await (
    await req("ticket", { id, system: "linear" }, env.EDITOR_TOKEN)
  ).json();
  assert.equal(created.ticket.key, "ENG-9");
  assert.match(created.message, /ENG-9 created/);
  const callsAfter = linearCalls;
  const repeat = JSON.parse(
    (await call("create_ticket", { id, system: "linear" }, env.EDITOR_TOKEN))
      .content[0].text,
  );
  assert.equal(repeat.existing, true);
  assert.equal(linearCalls, callsAfter);
  assert.equal(
    (await call("create_ticket", { id, system: "linear" })).isError,
    true,
  );
  assert.deepEqual(
    (await (await req("workspace")).json()).matches[0].tickets.map(
      (t) => t.url,
    ),
    ["https://linear.app/acme/issue/ENG-9"],
  );
  const searched = JSON.parse(
    (await call("search_opportunities", {})).content[0].text,
  );
  assert.equal(searched[0].tickets[0].key, "ENG-9");
  // A second Linear setup gets its own key, and targets name their team.
  const second = await (
    await req("connect", {
      id: "linear",
      add: true,
      values: { LINEAR_TEAM: "OPS", LINEAR_API_KEY: "lin_api_" + random() },
    })
  ).json();
  assert.equal(second.key, "linear:2");
  const both = await (await req("workspace")).json();
  assert.deepEqual(
    both.ticketTargets.map((t) => [t.id, t.name]),
    [
      ["github", "GitHub"],
      ["linear", "Linear · ENG"],
      ["linear:2", "Linear · OPS"],
    ],
  );
  assert.deepEqual(
    both.available.find((c) => c.id === "linear").setups.map((x) => x.label),
    ["ENG", "OPS"],
  );
  assert.equal(
    (
      await (
        await req("ticket", { id, system: "linear:2" }, env.EDITOR_TOKEN)
      ).json()
    ).ticket.key,
    "ENG-9",
  );
  assert.equal(
    (await req("ticket", { id, system: "linear:9" }, env.EDITOR_TOKEN)).status,
    400,
  );
  assert.equal(
    (await req("connect", { id: "openai", add: true, values: {} })).status,
    400,
  );
  await req("connect", { id: "linear:2", remove: true });
  await req("connect", { id: "linear", remove: true });
  assert.deepEqual(
    (await (await req("workspace")).json()).ticketTargets.map((t) => t.id),
    ["github"],
  );
  global.fetch = beforeLinear;
  await req("options", { provider: "rules", hour: 10, enabled: true });
  await store.tick(new Date("2026-01-02T12:00:00Z"));
  await store.tick(new Date("2026-01-02T14:00:00Z"));
  assert.deepEqual(
    (await store.all("jobs")).map((j) => j.id.split(":")[0]).sort(),
    ["daily", "suggest"],
  );
  // Model mode with the semantic prefilter.
  assert.equal(
    (
      await req("connect", {
        id: "openai",
        values: { OPENAI_MODEL: "test", OPENAI_API_KEY: random() },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await req("options", {
        provider: "openai",
        reviewer: "openai",
        embedder: "voyage",
        hour: 10,
        enabled: false,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req("options", {
        provider: "openai",
        reviewer: "openai",
        embedder: "openai",
        hour: 10,
        enabled: false,
      })
    ).status,
    200,
  );
  issues.push(
    {
      title: "Contractors keep logins after offboarding",
      body: "Former contractors still sign in weeks after their contracts end.",
      html_url: "https://example.org/contractors",
    },
    {
      title: "Quarterly earnings beat estimates",
      body: "Revenue grew on strong earnings in the retail segment.",
      html_url: "https://example.org/earnings",
    },
  );
  calls.model = 0;
  const scan = await (await req("run", {})).json();
  assert.equal(scan.added, 1, JSON.stringify(scan));
  assert.equal(calls.model, 2);
  const history = (await store.all("activity")).map((h) => h.note);
  assert(
    history.some((n) => /Prefilter kept 1 of 2/.test(n)),
    history.join("\n"),
  );
  const fresh = (await (await req("workspace")).json()).matches.find(
    (m) => m.url === "https://example.org/contractors",
  );
  assert.equal(fresh.score, 3);
  assert.equal(fresh.similarity, 0.6);
  const embedded = calls.embed;
  issues.push(
    {
      title: "Guest passes never expire",
      body: "Visitors keep building access for months.",
      html_url: "https://example.org/visitors",
    },
    {
      title: "Offboarding gap leaves contractor logins active",
      body: "A second outlet reports the same contractor access problem.",
      html_url: "https://example.org/contractors/?utm_source=newsletter",
    },
  );
  calls.model = 0;
  const again = await (await req("run", {})).json();
  assert.equal(again.merged, 1, JSON.stringify(again));
  assert.equal(calls.embed, embedded + 2);
  const merged = (await (await req("workspace")).json()).matches.find(
    (m) => m.url === "https://example.org/contractors",
  );
  assert.equal(merged.also.length, 1);
  // Weekly digest: generate, view over MCP, failed delivery to a private address, schedule.
  const viewerDigest = await (
    await req("digest", { generate: true }, env.VIEWER_TOKEN)
  ).status;
  assert.equal(viewerDigest, 403);
  const made = await (await req("digest", { generate: true })).json();
  assert.equal(
    made.digest.facts.counts.accepted_events,
    1,
    JSON.stringify(made),
  );
  assert.equal(made.digest.narrative.headline, "Access demand this week");
  assert.equal(
    (await (await req("workspace", null, env.VIEWER_TOKEN)).json()).digest.id,
    made.digest.id,
  );
  const viaMcp = await call("get_digest");
  assert(
    JSON.parse(viaMcp.content[0].text).text.includes("Access demand this week"),
  );
  assert.equal((await req("digest", { enabled: true, day: 9 })).status, 400);
  assert.equal(
    (
      await req("digest", {
        enabled: true,
        day: 5,
        webhook: "https://127.0.0.1/hook",
      })
    ).status,
    200,
  );
  const settings = (await (await req("workspace")).json()).digestSettings;
  assert.deepEqual(settings, {
    enabled: true,
    day: 5,
    webhookHost: "127.0.0.1",
  });
  assert(
    !JSON.stringify(await (await req("workspace")).json()).includes("/hook"),
  );
  const sent = await (
    await req("digest", { generate: true, deliver: true })
  ).json();
  assert.match(sent.message, /Delivery failed/);
  // Ask the map: every role may ask; citations are checked against the supplied evidence.
  assert.equal(
    (await req("ask", { question: "?" }, env.VIEWER_TOKEN)).status,
    400,
  );
  const asked = await (
    await req(
      "ask",
      { question: "Who wants contractor access to expire?" },
      env.VIEWER_TOKEN,
    )
  ).json();
  assert.equal(asked.enough_evidence, true, JSON.stringify(asked));
  assert.equal(asked.answer, "Teams want contractor access to expire.");
  assert.equal(asked.points[0].match_ids.length, 1);
  assert.deepEqual(
    asked.sources.map((x) => x.id),
    asked.points[0].match_ids,
  );
  assert(asked.considered >= 1 && asked.accepted >= asked.considered);
  const uncited = await (
    await req("ask", { question: "uncited question about access" })
  ).json();
  assert.equal(uncited.withheld, true);
  assert.deepEqual(uncited.points, []);
  assert(uncited.sources.length >= 1);
  const askedMcp = JSON.parse(
    (await call("ask_map", { question: "Who wants contractor access?" }))
      .content[0].text,
  );
  assert.equal(askedMcp.points.length, 1);
  // The viewer has asked twice (HTTP and MCP); a limit of two refuses the third.
  env.ASK_LIMIT_PER_HOUR = "2";
  assert.match(
    (
      await (
        await req("ask", { question: "One more question" }, env.VIEWER_TOKEN)
      ).json()
    ).error,
    /asked 2 questions in the last hour/,
  );
  assert.equal(
    (await req("ask", { question: "Admin still has room" })).status,
    200,
  );
  delete env.ASK_LIMIT_PER_HOUR;
  // Catalog suggestions: accept a model match the phrases missed, add unmatched themes.
  assert.equal(
    (await req("review", { id: fresh.id, status: "accepted" })).status,
    200,
  );
  for (const [n, title] of [
    [1, "Buyers ask for usage-based pricing"],
    [2, "Usage-based pricing spreads to analytics"],
  ]) {
    const st = await store.addStory("feed", {
      title,
      text: title + " in new markets.",
      url: "https://example.org/pricing-" + n,
    });
    await db.query("UPDATE stories SET cluster=id WHERE id=$1", [st.id]);
  }
  assert.equal(
    (await req("suggestions", { generate: true }, env.EDITOR_TOKEN)).status,
    403,
  );
  const sug = await (await req("suggestions", { generate: true })).json();
  assert.equal(sug.added, 2, JSON.stringify(sug));
  const pendingSug = (await (await req("workspace")).json()).suggestions;
  assert.deepEqual(pendingSug.map((x) => [x.type, x.term]).sort(), [
    ["add_term", "contracts end"],
    ["new_capability", "usage-based pricing"],
  ]);
  assert.equal(
    (await (await req("workspace", null, env.VIEWER_TOKEN)).json()).suggestions
      .length,
    0,
  );
  assert.equal(
    JSON.parse((await call("list_catalog_suggestions")).content[0].text).length,
    2,
  );
  const termSug = pendingSug.find((x) => x.type === "add_term");
  const capSug = pendingSug.find((x) => x.type === "new_capability");
  assert.equal(termSug.evidence[0].url, "https://example.org/contractors");
  await req("suggestions", { id: termSug.id, decision: "approved" });
  await req("suggestions", {
    id: capSug.id,
    decision: "approved",
    availability: "roadmap",
  });
  const newCatalog = (await (await req("workspace")).json()).catalog;
  assert(newCatalog[0].terms.endsWith(", contracts end"));
  assert.deepEqual(
    newCatalog.slice(1).map((c) => [c.product, c.capability, c.status]),
    [["Billing", "Usage pricing", "roadmap"]],
  );
  assert.equal(
    (await req("suggestions", { id: termSug.id, decision: "rejected" })).status,
    400,
  );
  assert.equal(
    (await (await req("suggestions", { generate: true })).json()).added,
    0,
  );
  // Source discovery: a productive site suggests its feed; a keyword without search is flagged.
  for (const n of [1, 2])
    await db.query(
      "INSERT INTO matches(id,payload,status) VALUES($1,$2,'accepted')",
      [
        "v" + n,
        JSON.stringify({
          id: "v" + n,
          storyId: "vendor-story-" + n,
          capId: newCatalog[0].id,
          title: "Vendor report " + n,
          quote: "",
          url: "https://vendor.example/post-" + n,
        }),
      ],
    );
  const kw = await store.signal({ kind: "keyword", value: "guest access" });
  const discovered = await (
    await req("suggestions", { generate: true })
  ).json();
  assert.equal(discovered.added, 2, JSON.stringify(discovered));
  const sources = (await (await req("workspace")).json()).suggestions;
  const feedSug = sources.find((x) => x.type === "add_feed");
  const dropSug = sources.find((x) => x.type === "remove_signal");
  assert.equal(feedSug.url, "https://vendor.example/news.xml");
  assert.equal(feedSug.evidence.length, 2);
  assert.equal(dropSug.capId, kw.id);
  assert.equal(
    JSON.parse((await call("list_catalog_suggestions")).content[0].text).find(
      (x) => x.type === "add_feed",
    ).url,
    feedSug.url,
  );
  await req("suggestions", { id: feedSug.id, decision: "approved" });
  await req("suggestions", { id: dropSug.id, decision: "approved" });
  const saved = (await (await req("workspace")).json()).signals;
  assert.deepEqual(
    saved.map((x) => [x.kind, x.value]),
    [["feed", "https://vendor.example/news.xml"]],
  );
  assert.equal(
    (await (await req("suggestions", { generate: true })).json()).added,
    0,
  );
  await db.query("DELETE FROM matches WHERE id IN ('v1','v2')");
  await db.query("DELETE FROM feedback WHERE id LIKE 'signal:%'");
  // Prompt evals over the review decisions made so far.
  const ws = await (await req("workspace")).json();
  const open = ws.matches
    .filter((x) => x.review === "pending")
    .map((x) => x.id);
  assert(open.length >= 1);
  assert.equal(
    (
      await req("review", {
        ids: [...open, "missing"],
        status: "dismissed",
      })
    ).status,
    400,
  );
  assert.equal(
    (await (await req("workspace")).json()).matches.filter(
      (x) => x.review === "pending",
    ).length,
    open.length,
  );
  assert.equal(
    (await req("review", { ids: open, status: "dismissed" }, env.VIEWER_TOKEN))
      .status,
    403,
  );
  assert.deepEqual(
    await (
      await req("review", {
        ids: open,
        status: "dismissed",
        note: "Bulk triage",
      })
    ).json(),
    { reviewed: open.length },
  );
  assert.match(
    (await (await req("eval", { start: true, size: 20, reps: 1 })).json())
      .error,
    /at least four/,
  );
  const earnings = (await store.all("stories")).find((r) =>
    r.payload.includes("Quarterly earnings"),
  );
  await db.query(
    "INSERT INTO matches(id,payload,status,cluster) VALUES($1,$2,'dismissed',$3)",
    [
      "e".repeat(24),
      JSON.stringify({
        id: "e".repeat(24),
        storyId: JSON.parse(earnings.payload).id,
        capId: newCatalog[0].id,
        product: "Access",
        capability: "Temporary access",
        quote: "Revenue grew",
      }),
      earnings.cluster,
    ],
  );
  assert.equal(
    (await req("eval", { export: true }, env.EDITOR_TOKEN)).status,
    403,
  );
  const exported = await (await req("eval", { export: true, size: 10 })).json();
  assert.equal(exported.cases.length, 4);
  await db.query("INSERT INTO jobs(id) VALUES('eval-running')");
  assert.match(
    (await (await req("eval", { start: true, size: 10, reps: 1 })).json())
      .error,
    /already running/,
  );
  await db.query("DELETE FROM jobs WHERE id='eval-running'");
  const evalRun = await store.startEval({ size: 10, reps: 1 });
  await evalRun.done;
  const [summary] = (await (await req("workspace")).json()).evals;
  assert.equal(summary.status, "done", JSON.stringify(summary));
  assert.equal(summary.rows, undefined);
  assert.deepEqual(
    [
      summary.metrics.tp,
      summary.metrics.fp,
      summary.metrics.tn,
      summary.metrics.fn,
    ],
    [2, 2, 0, 0],
  );
  assert.match(summary.config.proposer, /^openai:/);
  const full = await (await req("eval", { id: summary.id })).json();
  assert.equal(full.rows.length, 4);
  await store.tick(new Date("2026-12-18T13:00:00Z"));
  await store.tick(new Date("2026-12-18T14:00:00Z"));
  assert.equal(
    (await store.all("jobs")).filter((j) => j.id.startsWith("digest:")).length,
    1,
  );
  assert.equal(
    (await store.all("matches")).filter((r) =>
      r.payload.includes("contractors/?utm"),
    ).length,
    1,
  );
});
