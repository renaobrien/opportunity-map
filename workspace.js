// Public demos keep examples in memory. Signed-in workspaces load their catalog and matches
// from the hosted API. A packaged snapshot opens in read-only mode.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const config = window.mapConfig;
  const snapshot = window.packagedMap;
  let state = {
    organization: config.organization,
    accent: config.accent,
    signals: [],
    votes: {},
  };
  let demo = false,
    cloud = null;
  const hosted = document.documentElement.dataset.hosted === "true";
  const repo = config.repository;
  const deploy = "https://render.com/deploy?repo=" + encodeURIComponent(repo);
  const escapeText = (text) =>
    String(text || "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const date = new Date();
  const today = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  const daysAgo = (n) =>
    new Date(Date.parse(today + "T00:00:00Z") - n * 864e5)
      .toISOString()
      .slice(0, 10);
  const mark =
    '<svg aria-hidden="true" viewBox="0 0 36 36" width="32" height="32"><path fill="currentColor" d="M1 30V17h8v13zm12 0V10h8v20zm12 0V3h8v27z"/><path fill="var(--accent)" d="M1 5h8v8H1z"/></svg>';
  function brand() {
    const label = state.organization || config.organization;
    const name = label ? label + " / " + config.title : config.title;
    document.title = name;
    const logo = config.logo
      ? '<img class="brand-logo" alt="" src="' + escapeText(config.logo) + '">'
      : mark;
    document
      .querySelectorAll("[data-brand]")
      .forEach(
        (el) =>
          (el.innerHTML =
            logo +
            "<h1>" +
            (label ? "<b>" + escapeText(label) + "</b><i> / </i>" : "") +
            escapeText(config.title) +
            "</h1>"),
      );
    const root = document.documentElement.style;
    let color = state.accent;
    if (!/^#[a-f0-9]{6}$/i.test(color)) color = "#C63D21";
    const rgb = color.match(/\w\w/g).map((n) => parseInt(n, 16));
    root.setProperty("--brand", color);
    root.setProperty("--night", "color-mix(in srgb," + color + " 55%,white)");
    root.setProperty("--rgb", rgb.join(","));
    root.setProperty(
      "--contrast",
      rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 153 ? "#111" : "#fff",
    );
  }
  function download(name, content, type = "application/json") {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function demoEntries() {
    const rows = [
      [
        "Access",
        "Temporary access",
        "roadmap",
        "Give contractors a pass that expires at the end of a shift",
        "Shared accounts remain active after handover.",
        "Operations leads",
      ],
      [
        "Access",
        "Temporary access",
        "roadmap",
        "Set a 30-minute limit on supplier visits",
        "Supplier visits regularly run past their booked time.",
        "Site managers",
      ],
      [
        "Access",
        "Temporary access",
        "roadmap",
        "Grant incident responders access for one hour",
        "On-call engineers need brief access during outages.",
        "Response teams",
      ],
      [
        "Access",
        "Temporary access",
        "roadmap",
        "Automatically close guest accounts after training",
        "Training accounts are still active the following month.",
        "Training coordinators",
      ],
      [
        "Insights",
        "Activity history",
        "covered",
        "Export a weekly access review",
        "Auditors request a timeline of permission changes.",
        "Auditors",
      ],
      [
        "Insights",
        "Activity history",
        "covered",
        "Show the last editor on every shared file",
        "Editors need to trace changes made overnight.",
        "Editors",
      ],
      [
        "Insights",
        "Activity history",
        "covered",
        "Trace every change to a support ticket",
        "Escalations lack a clear handoff history.",
        "Support leads",
      ],
      [
        "Automation",
        "Approval routing",
        "gap",
        "Route large purchases to a second reviewer",
        "High-value orders only receive one approval.",
        "Finance teams",
      ],
      [
        "Automation",
        "Approval routing",
        "gap",
        "Send urgent requests to the on-call reviewer",
        "Time-sensitive requests wait in an unattended inbox.",
        "Service managers",
      ],
      [
        "Insights",
        "Anomaly alerts",
        "roadmap",
        "Flag unusual download volumes",
        "Large file transfers are found during monthly reviews.",
        "Security analysts",
      ],
      [
        "Insights",
        "Anomaly alerts",
        "roadmap",
        "Detect unexpected after-hours activity",
        "Weekend activity goes unnoticed until Monday.",
        "Administrators",
      ],
      [
        "Access",
        "Device inventory",
        "covered",
        "List idle devices before contract renewal",
        "Teams pay for devices they no longer use.",
        "IT managers",
      ],
      [
        "Automation",
        "Batch editing",
        "gap",
        "Update a whole group in one action",
        "New hires require dozens of manual changes.",
        "Team leads",
      ],
    ];
    const headlines = [
      "Facilities platform adds timed passes for contractors",
      "Supplier review finds old visitor credentials still in use",
      "Incident response teams test one-hour access windows",
      "Training provider pilots expiring guest accounts",
      "Audit teams call for weekly access reports",
      "Collaboration tools add version histories for shared files",
      "Help desk survey finds gaps in escalation records",
      "Procurement teams introduce a second sign-off for large orders",
      "Service desks trial automatic escalation for urgent tickets",
      "Security teams shorten the time to detect bulk downloads",
      "Weekend activity becomes a focus for access reviews",
      "IT survey links unused devices to unnecessary renewals",
      "Growing teams ask for faster group onboarding",
    ];
    return rows.map(
      ([product, capability, status, application, problem, buyer], i) => ({
        title: headlines[i],
        quote: problem,
        reason:
          "This example connects a reported need to " +
          capability.toLowerCase() +
          ".",
        id: "sample-" + i,
        product,
        capability,
        status,
        application,
        problem,
        buyer,
        // Spread over three weeks so the demo shows rising and falling capabilities.
        date: daysAgo([0, 9, 2, 1, 15, 3, 8, 5][i % 8]),
        url: "",
        source: [
          "Security bulletin",
          "Industry news",
          "Research digest",
          "Release notes",
        ][i % 4],
      }),
    );
  }
  function compile(entries) {
    const days = new Map(),
      caps = new Map(),
      priorities = new Map(),
      events = new Set();
    for (const row of entries) {
      // Count each event once per capability, even if older scans stored duplicates.
      const event = JSON.stringify([
        row.clusterId || row.storyId || row.id,
        row.capId || row.capability,
      ]);
      if (events.has(event)) continue;
      events.add(event);
      const {
        id,
        product,
        capability,
        status,
        application,
        source,
        problem,
        date,
        buyer,
        url,
      } = row;
      if (!days.has(date)) days.set(date, { date, items: [], sources: [] });
      const day = days.get(date);
      for (const [name, address] of [
        [source, url],
        ...(row.also || []).map((a) => [a.source, a.url]),
      ])
        if (!day.sources.some((s) => s.name === name))
          day.sources.push({
            name,
            kind: "business_news",
            status: "ok",
            publisher: "primary",
            reason: demo
              ? "Illustrative source"
              : "Collected by the monitoring service",
            address,
          });
      const ref = JSON.stringify([product, capability]);
      if (!caps.has(ref)) {
        const code = "C" + (caps.size + 1);
        caps.set(ref, {
          id: code,
          name: capability,
          product,
          status: { covered: "released", roadmap: "planned", gap: "unknown" }[
            status
          ],
          source,
        });
        priorities.set(ref, {
          id: code,
          name: capability,
          product,
          signals: [],
          score: 0,
        });
      }
      const cap = caps.get(ref),
        priority = priorities.get(ref);
      priority.signals.push({
        date,
        title: application,
        kind_text: source,
        url,
      });
      priority.score++;
      const op = {
        id,
        application,
        products: [product],
        kind: "product_initiative",
        how: row.reason || application,
        label: status,
        capability_ids: [cap.id],
        gap_ids: [],
        exists_today: status === "covered" ? [cap.id] : [],
        needs_building: { capabilities: status === "roadmap" ? [cap.id] : [] },
        new_feature: status === "gap" ? capability : "",
        buyer_segment: buyer || "Unspecified audience",
        why_it_matters: problem,
        evidence: row.quote ? [{ quote: row.quote, found: true }] : [],
        unconfirmed_reasons: [],
        verification: { details: [] },
        tickets: row.tickets || [],
      };
      day.items.push({
        id,
        title: row.title || problem || source,
        url,
        published: date,
        sources: [
          { source, url },
          ...(row.also || []).map((a) => ({ source: a.source, url: a.url })),
        ],
        severity: {},
        opportunities: [op],
      });
    }
    for (const c of cloud?.catalog || []) {
      const ref = JSON.stringify([c.product, c.capability]);
      if (!caps.has(ref))
        caps.set(ref, {
          id: c.id,
          name: c.capability,
          product: c.product,
          status: { covered: "released", roadmap: "planned", gap: "unknown" }[
            c.status
          ],
          source: "Product catalog",
        });
    }
    if (!days.size) days.set(today, { date: today, items: [], sources: [] });
    return {
      manual: true,
      anchor: today,
      days: [...days.values()],
      catalog: {
        capabilities: [...caps.values()],
        snapshot: {
          as_of: entries
            .map((e) => e.date)
            .sort()
            .at(-1),
        },
      },
      priority: {
        capabilities: [...priorities.values()].sort(
          (a, b) => b.score - a.score,
        ),
      },
    };
  }
  const dialog = $("settings");
  // Panels may set a key handler; it runs only while the dialog is open.
  let keyHandler = null;
  document.addEventListener("keydown", (e) => {
    if (dialog.open && keyHandler) keyHandler(e);
  });
  function modal(title, html) {
    dialog.innerHTML =
      '<div class="modal-head"><h2 id="dialogTitle">' +
      title +
      '</h2><button type="button" class="x" id="dismiss" aria-label="Close">×</button></div>' +
      html;
    $("dismiss").onclick = () => dialog.close();
    keyHandler = null;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  function branding() {
    return `<label>Organization name <span>Optional</span><input name="organization" maxlength="50" placeholder="Your organization" value="${escapeText(state.organization)}"></label>
    <label>Accent color<div class="picker"><input type="color" name="accent" aria-label="Accent color" value="${escapeText(state.accent)}"><output>${escapeText(state.accent)}</output></div></label>`;
  }
  function terrain() {
    let paths = "";
    for (let i = 0; i < 33; i++) {
      let d = "";
      for (let j = 0; j <= 240; j++) {
        const a = (j * Math.PI) / 120,
          r = 15 + i * 10,
          noise =
            1 +
            0.085 * Math.sin(a * 3 + i * 0.052) +
            0.055 * Math.cos(a * 5 - i * 0.041) +
            0.021 * Math.sin(a * 8);
        const x =
          290 +
          Math.cos(a) * r * noise * 1.2 +
          36 * Math.sin(i * 0.16) +
          (28 * Math.sin(2 * a) * i) / 25;
        const y =
          190 +
          Math.sin(a) * r * noise * 0.87 +
          i * 2 -
          (16 * Math.cos(3 * a) * i) / 20 -
          0.29 * (x - 290);
        d += (j ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
      }
      paths +=
        '<path d="' +
        d +
        'Z" stroke-width="' +
        (i % 5 === 0 ? 1.4 : 0.8) +
        '"/>';
    }
    return `<svg viewBox="0 0 580 454" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs><pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill="currentColor" opacity=".26"/></pattern></defs>
      <rect width="580" height="454" fill="url(#dots)"/><g stroke="currentColor" opacity=".44" fill="none">${paths}</g>
      <path d="M84 320L187 257 290 190 398 218 508 105" stroke="var(--accent)" fill="none" stroke-width="2.8" stroke-dasharray="6 4"/>
      ${[
        [84, 320],
        [187, 257],
        [290, 190],
        [398, 218],
        [508, 105],
      ]
        .map(
          ([x, y], i) =>
            `<g transform="translate(${x} ${y})"><circle r="${i === 2 ? 20 : 10}" fill="var(--bg)" stroke="var(--accent)" stroke-width="2"/><circle r="${i === 2 ? 13 : 5}" fill="var(--accent)"/></g>`,
        )
        .join("")}
      </svg>`;
  }
  const esc = escapeText;
  const button = (id, label, primary = false) =>
    `<button type="button" class="btn ${primary ? "primary" : ""}" id="${id}">${label}</button>`;
  const bind = (id, action) => {
    if ($(id)) $(id).onclick = action;
  };
  async function api(path, data, token) {
    const res = await fetch("/api/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const json = await res.json();
    if (!res.ok) throw Error(json.error || "Request failed.");
    return json;
  }
  async function refresh() {
    cloud = await api("workspace");
    state = { ...cloud.options, votes: cloud.votes, signals: cloud.signals };
    brand();
  }
  function landing() {
    $("setup").innerHTML =
      `<div class="shell"><header><div class="brand" data-brand></div><button class="quiet" id="guide">Setup guide <span>↗</span></button></header>
      <div class="welcome"><section class="intro"><div class="eyebrow"><i></i> Product intelligence</div>
        <h2>See where news<br>meets your<br>roadmap.</h2>
        <p>Track industry news against your product catalog. See which capabilities keep coming up, what you already offer, and where to build next.</p>
        ${
          hosted
            ? `<form id="signin" class="stack-form"><label>Workspace access token<input type="password" name="token" autocomplete="current-password" required></label><button class="btn primary">Open workspace →</button><p id="signError" role="alert"></p></form>`
            : `<a class="btn primary wide" href="${deploy}" target="_blank" rel="noopener">Deploy your map <span>↗</span></a><a class="quiet" href="${repo}" target="_blank" rel="noopener">View on GitHub ↗</a>`
        }
      </section><aside class="example"><div class="art" id="art"></div><div class="sample"><div><h3>Explore a sample map</h3><p>Fictional entries disappear when you exit.</p></div>${button("demo", "Explore demo &nbsp; ↗")}</div></aside></div>
      <footer><span>Opportunity Map</span><span>${hosted ? "Private workspace" : "White-label edition"}</span></footer></div>`;
    brand();
    $("art").innerHTML = terrain();
    bind("demo", () => {
      demo = true;
      launch();
    });
    bind("guide", guide);
    if (hosted)
      $("signin").onsubmit = async (e) => {
        e.preventDefault();
        const form = e.target;
        try {
          await api("login", {}, form.elements.token.value.trim());
          form.reset();
          await refresh();
          launch();
        } catch (err) {
          $("signError").textContent = err.message;
        }
      };
  }
  function guide() {
    modal(
      "From news to your first match",
      `<div class="guide">
      <h3>1. Open a workspace</h3><p>${hosted ? "Use the access token from your administrator." : "Deploy a private workspace on Render. Review hosting costs before confirming. Open the deployed URL and sign in with the generated admin token."}</p>
      <h3>2. Describe your product</h3><p>Add a capability, its availability and phrases that might appear in news coverage. For example, a team building access controls might track “temporary access” and “guest accounts”.</p>
      <h3>3. Connect a source</h3><p>Start with an HTTPS news feed. Test access and save it. You can also connect GitHub, Slack, Google Docs or Notion.</p>
      <h3>4. Run a scan</h3><p>Keyword matching works without a model key. For AI analysis, connect a provider and choose a proposer and reviewer. Enable a daily scan when ready.</p>
      <h3>5. Review the evidence</h3><p>Review each proposed match and accept or dismiss it. Only accepted matches enter the ranking. Select a capability to see the articles behind it.</p>
      <h3>Remove sample data</h3><p>Choose Exit demo or close the tab. The demo never writes to the workspace database.</p>${button("gotIt", "Got it", true)}</div>`,
    );
    bind("gotIt", () => (cloud ? manage() : dialog.close()));
  }
  function panel(title, body) {
    modal(
      title,
      `<div class="guide">${body}<p class="error" id="message" role="status"></p><div class="buttons">${button("back", "← Workspace")}${button("done", "View map")}</div></div>`,
    );
    bind("back", manage);
    bind("done", () =>
      !cloud.catalog.length ? dialog.close() : location.reload(),
    );
    $("dismiss").onclick = () =>
      !cloud.catalog.length ? dialog.close() : location.reload();
  }
  async function act(task, after) {
    const msg = $("message");
    if (msg) msg.textContent = "Working…";
    const buttons = [...dialog.querySelectorAll("button")];
    buttons.forEach((b) => (b.disabled = true));
    try {
      const result = await task();
      await refresh();
      if (after) after(result);
      else if (msg) msg.textContent = result.message || "Saved.";
    } catch (e) {
      if (msg) msg.textContent = e.message;
      else alert(e.message);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  const admin = () => cloud.role === "admin";
  const pending = () => cloud.matches.filter((m) => m.review === "pending");
  function manage() {
    const a = admin(),
      connected = cloud.available.filter((s) => s.connected && !s.model).length;
    modal(
      "Workspace",
      `<div class="guide"><p>Signed in as ${esc(cloud.role)} · ${cloud.options.enabled ? "Daily scan at " + String(cloud.options.hour).padStart(2, "0") + ":00 UTC" : "Schedule off"}</p>
      ${a ? `<div class="menu">${button("identity", "01 &nbsp; Branding")}${button("catalog", "02 &nbsp; Product catalog · " + cloud.catalog.length)}${button("sourcesMenu", "03 &nbsp; Sources &amp; tickets · " + connected)}${button("agents", "04 &nbsp; Models &amp; schedule")}${button("digestSetup", "05 &nbsp; Weekly digest")}${button("suggestPanel", "06 &nbsp; Suggestions · " + (cloud.suggestions || []).length)}${button("evalPanel", "07 &nbsp; Evaluate prompts")}${button("scan", "Run a scan →", true)}</div>` : ""}
      ${button("review", "Review matches · " + pending().length)}${button("log", "News inbox &amp; activity")}${button("digestView", "Weekly digest")}
      <p id="message" role="status"></p><div class="buttons">${button("help", "Guide")}${button("logout", "Sign out")}${button("done", "View map")}</div></div>`,
    );
    bind("identity", identity);
    bind("catalog", () => catalog());
    bind("sourcesMenu", () => connectors(false));
    bind("agents", () => connectors(true));
    bind("review", review);
    bind("digestView", () => digestPanel(false));
    bind("digestSetup", () => digestPanel(true));
    bind("suggestPanel", suggestionPanel);
    bind("evalPanel", () => evalPanel());
    bind("help", guide);
    bind("log", historyPanel);
    bind("logout", async () => {
      await api("logout", {});
      location.reload();
    });
    bind("done", () =>
      !cloud.catalog.length ? dialog.close() : location.reload(),
    );
    bind("scan", () =>
      act(
        () => api("run", {}),
        (r) => {
          manage();
          $("message").textContent = r.message + " · See activity for details.";
        },
      ),
    );
    $("dismiss").onclick = () =>
      !cloud.catalog.length ? dialog.close() : location.reload();
  }
  function identity() {
    panel(
      "Branding",
      `<form class="stack-form" id="brandForm">${branding()}<button class="btn primary">Save branding</button></form>`,
    );
    const form = $("brandForm");
    form.elements.accent.oninput = (e) =>
      (form.querySelector("output").value = e.target.value);
    form.onsubmit = (e) => {
      e.preventDefault();
      act(() => api("options", Object.fromEntries(new FormData(form))), manage);
    };
  }
  function catalog(c = {}) {
    panel(
      "Product catalog",
      `<p>Map each capability to the phrases you expect to see in news. The availability you choose controls how the map labels matches.</p>
      <form class="stack-form" id="capForm"><label>Product<input name="product" required maxlength="100" value="${esc(c.product)}"></label>
      <label>Capability<input name="capability" required maxlength="120" value="${esc(c.capability)}"></label>
      <label>Availability<select name="status"><option value="covered">Exists today</option><option value="roadmap">On the roadmap</option><option value="gap">Needs a new feature</option></select></label>
      <label>Search phrases, separated by commas<input required name="terms" maxlength="700" placeholder="temporary access, guest accounts" value="${esc(c.terms)}"></label>
      <button class="btn primary">${c.id ? "Update" : "Add"} capability</button></form>
      <div>${cloud.catalog.map((v, i) => `<div class="signal"><div>${esc(v.capability)}<p>${esc(v.product)}</p></div>${button("edit" + i, "Edit")}${button("del" + i, "Remove")}</div>`).join("")}</div>`,
    );
    const form = $("capForm");
    form.elements.status.value = c.status || "covered";
    form.onsubmit = (e) => {
      e.preventDefault();
      act(
        () =>
          api("catalog", {
            ...Object.fromEntries(new FormData(form)),
            id: c.id,
          }),
        () => catalog(),
      );
    };
    cloud.catalog.forEach((v, i) => {
      bind("edit" + i, () => catalog(v));
      bind("del" + i, () => {
        if (
          confirm(
            "Stop tracking this capability? Historical matches will remain.",
          )
        )
          act(
            () => api("catalog", { id: v.id, remove: true }),
            () => catalog(),
          );
      });
    });
  }
  // One row per setup, so a second GitHub repo or Jira project has its own entry.
  const menuOf = (items) =>
    `<div class="menu">${items
      .flatMap((c) =>
        c.connected
          ? c.setups.map((s) =>
              button(
                "setup-" + s.key,
                esc(c.name) +
                  (c.setups.length > 1 && s.label ? " · " + esc(s.label) : "") +
                  "<span>Connected</span>",
              ),
            )
          : [button("service" + c.id, esc(c.name) + "<span>Set up →</span>")],
      )
      .join("")}</div>`;
  const bindMenu = (items) =>
    items.forEach((c) => {
      bind("service" + c.id, () => connect(c, null));
      c.setups.forEach((s) => bind("setup-" + s.key, () => connect(c, s.key)));
    });
  function connectors(model) {
    const list = cloud.available.filter((c) => c.model === model),
      o = cloud.options;
    const choices = (selected) =>
      [
        ["rules", "Keyword matching"],
        ...list
          .filter((c) => c.connected && c.generates)
          .map((c) => [c.id, c.name]),
      ]
        .map(
          ([key, name]) =>
            `<option value="${key}" ${key === selected ? "selected" : ""}>${name}</option>`,
        )
        .join("");
    panel(
      model ? "Models and schedule" : "Sources and ticket systems",
      `
      <p>${model ? "Keyword matching needs no model. When enabled, AI sends source excerpts and catalog details to the selected providers. Their usage fees may apply." : "Select a connector to test access. Start with an RSS or Atom feed for a key-free scan. Sources are read-only. Ticket systems write only when someone creates an issue from a match."}</p>
      ${
        model
          ? menuOf(list)
          : `<h3>Sources</h3>${menuOf(list.filter((c) => !c.ticket))}
      <h3>Ticket systems</h3><p>Scan issues as customer requests, and create issues from accepted matches on the map. GitHub issues and releases are set up here.</p>${menuOf(list.filter((c) => c.ticket))}`
      }
      ${
        model
          ? `<form id="scanForm" class="stack-form"><label>Proposer<select name="provider">${choices(o.provider)}</select></label><label>Reviewer<select name="reviewer">${choices(o.reviewer)}</select></label>
      <label>Semantic prefilter<select name="embedder">${[["off", "Off"], ...list.filter((c) => c.connected && c.embeds).map((c) => [c.id, c.name])].map(([key, name]) => `<option value="${key}" ${key === (o.embedder || "off") ? "selected" : ""}>${name}</option>`).join("")}</select><small>Ranks new stories by meaning so model calls go to the most relevant ones, and sends each story only its closest capabilities. Uses OpenAI, Ollama or Voyage embeddings. Anthropic offers no embeddings, so pair it with one of these.</small></label>
      <label>Daily scan hour in UTC<input type="number" name="hour" min="0" max="23" required value="${o.hour}"></label>
      <label class="schedule"><input type="checkbox" name="enabled" ${o.enabled ? "checked" : ""}> Enable daily scans</label>
      <button class="btn primary">Save monitoring settings</button></form>`
          : ""
      }`,
    );
    bindMenu(list);
    if (model) {
      const f = $("scanForm"),
        p = f.elements.provider,
        r = f.elements.reviewer;
      function sync() {
        r.disabled = p.value === "rules";
        f.elements.embedder.disabled = p.value === "rules";
        if (!r.disabled && r.value === "rules") r.value = p.value;
      }
      p.onchange = sync;
      sync();
      f.onsubmit = (e) => {
        e.preventDefault();
        act(
          () =>
            api("options", {
              provider: p.value,
              reviewer: r.value,
              embedder: f.elements.embedder.value,
              hour: +f.elements.hour.value,
              enabled: f.elements.enabled.checked,
            }),
          manage,
        );
      };
    }
  }
  function connect(c, key) {
    const setup = c.setups.find((s) => s.key === key);
    const values = setup?.values || {};
    const more = !c.model && c.setups.length < 5;
    panel(
      esc(c.name) +
        (setup?.label
          ? " · " + esc(setup.label)
          : setup
            ? ""
            : c.connected
              ? " · new setup"
              : ""),
      `<p>${esc(c.help)}</p><form id="connectForm" class="stack-form" autocomplete="off">
      ${c.fields
        .filter((f) => f !== "OLLAMA_URL")
        .map((f) => {
          const key = f.replace("?", ""),
            secret = /TOKEN|KEY|SECRET|WEBHOOK/.test(key);
          if (key === "SCAN")
            return `<label class="schedule"><input type="checkbox" name="SCAN" ${values.SCAN === "off" ? "" : "checked"}> Scan new issues as news</label>`;
          return `<label>${esc(key.replaceAll("_", " "))}${f.endsWith("?") ? " (optional)" : ""}<input name="${key}" type="${secret ? "password" : "text"}" value="${esc(values[key])}" placeholder="${secret && setup ? "Leave blank to retain secret" : ""}" autocomplete="off"></label>`;
        })
        .join("")}
      <p>${c.model ? "Testing sends a short model request. Provider fees may apply." : c.id === "webhook" ? "Testing posts a test payload to the URL." : "Testing reads the selected source without adding items to your map."} Secrets are encrypted on the server.</p>
      <button class="btn primary">Test and save</button></form>${setup ? button("remove", "Disconnect") : ""}${setup && more ? button("addSetup", "Add another " + esc(c.name) + " setup") : ""}`,
    );
    bind("back", () => connectors(c.model));
    $("connectForm").onsubmit = (e) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.target));
      if (e.target.elements.SCAN)
        values.SCAN = e.target.elements.SCAN.checked ? "on" : "off";
      act(
        () =>
          api(
            "connect",
            setup
              ? { id: setup.key, values }
              : { id: c.id, add: c.connected, values },
          ),
        (r) => {
          connectors(c.model);
          $("message").textContent = r.message + " Saved.";
        },
      );
    };
    bind("addSetup", () => connect(c, null));
    bind("remove", () => {
      if (confirm("Disconnect this service and remove its stored credentials?"))
        act(
          () => api("connect", { id: setup.key, remove: true }),
          () => connectors(c.model),
        );
    });
  }
  // Review queue state survives re-renders: the focused card and the selection.
  const triage = { focus: 0, selected: new Set(), busy: false };
  // Wraps catalog phrases in <mark>. Splits the raw text so escaping stays intact.
  function highlight(text, terms) {
    const list = [
      ...new Set(
        terms.map((t) => String(t).trim()).filter((t) => t.length >= 2),
      ),
    ].sort((a, b) => b.length - a.length);
    if (!list.length) return esc(text);
    const re = new RegExp(
      "(" +
        list.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") +
        ")",
      "gi",
    );
    return String(text || "")
      .split(re)
      .map((part, i) => (i % 2 ? "<mark>" + esc(part) + "</mark>" : esc(part)))
      .join("");
  }
  function review() {
    const queue = pending().sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    const editor = cloud.role !== "viewer";
    const ids = new Set(queue.map((m) => m.id));
    triage.selected.forEach((id) => ids.has(id) || triage.selected.delete(id));
    triage.focus = Math.max(0, Math.min(triage.focus, queue.length - 1));
    const termsFor = (m) => {
      const cap = cloud.catalog.find((c) => c.id === m.capId);
      return [
        ...(m.hits || []),
        ...(cap ? [cap.capability, ...cap.terms.split(",")] : []),
      ];
    };
    const strength = (m) =>
      m.score == null
        ? ""
        : `<span class="strength" title="${m.scoreSource === "model" ? "Reviewer strength, 1 to 5" : "Matched catalog terms"}">${m.scoreSource === "model" ? "Strength " + m.score + "/5" : m.score + (m.score === 1 ? " term" : " terms")}</span>`;
    const card = (m, i) => {
      const terms = termsFor(m);
      return `<article class="candidate${i === triage.focus ? " focused" : ""}" data-i="${i}">
      <p>${editor ? `<input type="checkbox" class="pick" id="pick${i}" aria-label="Select this match"${triage.selected.has(m.id) ? " checked" : ""}>` : ""}${esc(m.product)} / ${esc(m.capability)} ${strength(m)}</p>
      <h3>${esc(m.application)}</h3><blockquote>${highlight(m.quote, terms)}</blockquote><p>${esc(m.reason)}</p>
      ${m.hits?.length && m.scoreSource === "model" ? `<p class="hits">Matched phrases: ${m.hits.map((h) => `<mark>${esc(h)}</mark>`).join(" ")}</p>` : ""}
      ${m.excerpt ? `<details class="also excerpt" id="excerpt${i}"><summary>Source excerpt</summary><p>${highlight(m.excerpt, terms)}</p></details>` : ""}
      ${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener" id="open${i}">Open source ↗</a>` : ""}${m.also?.length ? `<details class="also"><summary>Also reported by ${m.also.length} more ${m.also.length === 1 ? "source" : "sources"}</summary>${m.also.map((a) => `<p>${esc(a.source)} · ${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.title)}</a>` : esc(a.title)}</p>`).join("")}</details>` : ""}${editor ? `<label class="note">Why? Optional. Later scans learn from it.<input id="note${i}" maxlength="300" placeholder="e.g. competitor news, not a customer need"></label><div class="buttons">${button("accept" + i, "Accept", true)}${button("dismiss" + i, "Dismiss")}</div>` : ""}</article>`;
    };
    const picked = triage.selected.size;
    panel(
      "Review matches",
      queue.length
        ? `<p class="keys">${queue.length} pending · keys: <kbd>j</kbd>/<kbd>k</kbd> move${editor ? " · <kbd>a</kbd> accept · <kbd>d</kbd> dismiss · <kbd>x</kbd> select · <kbd>n</kbd> note" : ""} · <kbd>e</kbd> excerpt · <kbd>o</kbd> open source</p>
        ${
          editor
            ? `<div class="triage"><label><input type="checkbox" id="pickAll"${picked === queue.length ? " checked" : ""}> Select all</label>
          <label class="note">Note for selected <input id="bulkNote" maxlength="300" placeholder="Optional"></label>
          <div class="buttons">${button("bulkAccept", "Accept " + picked + " selected", true)}${button("bulkDismiss", "Dismiss " + picked + " selected")}</div></div>`
            : ""
        }` + queue.map(card).join("")
        : "<p>No pending matches. Run a scan or review the news inbox.</p>",
    );
    if (!queue.length) return;
    const cards = [...dialog.querySelectorAll("article.candidate")];
    const setFocus = (i, scroll = true) => {
      triage.focus = Math.max(0, Math.min(i, queue.length - 1));
      cards.forEach((c, j) =>
        c.classList.toggle("focused", j === triage.focus),
      );
      if (scroll) cards[triage.focus].scrollIntoView({ block: "nearest" });
    };
    cards.forEach((c, i) =>
      c.addEventListener("click", () => setFocus(i, false)),
    );
    if (triage.focus) setFocus(triage.focus);
    async function decide(list, status, note) {
      const msg = $("message");
      msg.textContent = "Saving…";
      triage.busy = true;
      dialog.querySelectorAll("button").forEach((b) => (b.disabled = true));
      try {
        const r = await api(
          "review",
          list.length === 1
            ? { id: list[0], status, note }
            : { ids: list, status, note },
        );
        // Update locally: the map reloads when the panel closes.
        cloud.matches = cloud.matches
          .map((m) => (list.includes(m.id) ? { ...m, review: status } : m))
          .filter((m) => m.review !== "dismissed");
        list.forEach((id) => triage.selected.delete(id));
        review();
        $("message").textContent =
          (status === "accepted" ? "Accepted " : "Dismissed ") +
          r.reviewed +
          (r.reviewed === 1 ? " match." : " matches.");
      } catch (e) {
        msg.textContent = e.message;
        dialog.querySelectorAll("button").forEach((b) => (b.disabled = false));
      } finally {
        triage.busy = false;
      }
    }
    const one = (i, status) =>
      decide([queue[i].id], status, $("note" + i)?.value.trim() || "");
    if (editor) {
      queue.forEach((m, i) => {
        bind("accept" + i, () => one(i, "accepted"));
        bind("dismiss" + i, () => one(i, "dismissed"));
        $("pick" + i).onchange = (e) => {
          e.target.checked
            ? triage.selected.add(m.id)
            : triage.selected.delete(m.id);
          review();
        };
      });
      $("pickAll").onchange = (e) => {
        queue.forEach((m) =>
          e.target.checked
            ? triage.selected.add(m.id)
            : triage.selected.delete(m.id),
        );
        review();
      };
      ["bulkAccept", "bulkDismiss"].forEach((id) => {
        $(id).disabled = !picked;
        bind(id, () =>
          decide(
            [...triage.selected],
            id === "bulkAccept" ? "accepted" : "dismissed",
            $("bulkNote").value.trim(),
          ),
        );
      });
    }
    keyHandler = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
        if (e.key === "Escape" && e.target.type !== "checkbox") {
          e.preventDefault();
          e.target.blur();
        }
        return;
      }
      const i = triage.focus;
      const keys = {
        j: () => setFocus(i + 1),
        ArrowDown: () => setFocus(i + 1),
        k: () => setFocus(i - 1),
        ArrowUp: () => setFocus(i - 1),
        e: () => {
          const d = $("excerpt" + i);
          if (d) d.open = !d.open;
        },
        o: () => $("open" + i)?.click(),
        ...(editor
          ? {
              a: () => one(i, "accepted"),
              d: () => one(i, "dismissed"),
              x: () => $("pick" + i).click(),
              n: () => $("note" + i).focus(),
            }
          : {}),
      };
      if (!keys[e.key] || triage.busy) return;
      e.preventDefault();
      keys[e.key]();
    };
  }
  function digestView(d) {
    if (!d)
      return "<p>No digest yet. An admin can generate one under Workspace → Weekly digest.</p>";
    const f = d.facts,
      n = d.narrative,
      evidence = new Map([...f.strongest, ...f.waiting].map((m) => [m.id, m]));
    const link = (m) =>
      m.url
        ? `<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.source || "Source")}</a>`
        : esc(m.source || "");
    const avail = {
      covered: "exists",
      roadmap: "on roadmap",
      gap: "not built",
    };
    const change = (r) => {
      const v = r.mentions - r.previous_period;
      return (v > 0 ? "+" : "") + v + " vs prior week";
    };
    return `<article class="digest">
      <h3>${esc(n?.headline || "Week ending " + f.period.end)}</h3>
      <p class="digest-meta">${esc(f.period.start)} to ${esc(f.period.end)} · ${f.counts.accepted_events} accepted ${f.counts.accepted_events === 1 ? "event" : "events"} from ${f.counts.reports} ${f.counts.reports === 1 ? "report" : "reports"} · ${f.counts.stories_collected} ${f.counts.stories_collected === 1 ? "story" : "stories"} collected · ${f.counts.awaiting_review} awaiting review</p>
      ${n?.summary ? `<p>${esc(n.summary)}</p>` : ""}
      ${
        n?.highlights?.length
          ? `<h4>Highlights</h4><ul>${n.highlights
              .map(
                (h) =>
                  `<li>${esc(h.text)} <span class="cites">${h.match_ids
                    .map((id) => evidence.get(id))
                    .filter(Boolean)
                    .map(link)
                    .join(", ")}</span></li>`,
              )
              .join("")}</ul>`
          : ""
      }
      ${f.top.length ? `<h4>Top capabilities</h4><ul>${f.top.map((r) => `<li>${esc(r.product)} / ${esc(r.capability)}: ${r.mentions} · ${change(r)} · ${avail[r.availability] || esc(r.availability)}</li>`).join("")}</ul>` : ""}
      ${f.strongest.length ? `<h4>Strongest evidence</h4><ul>${f.strongest.map((m) => `<li>${esc(m.application)} · ${esc(m.product)} / ${esc(m.capability)}${m.score ? " · strength " + m.score + "/5" : ""} · ${link(m)}</li>`).join("")}</ul>` : ""}
      ${f.counts.accepted_events ? "" : "<p>No accepted matches this week.</p>"}
      ${n ? `<p class="digest-meta">Summary written by ${esc(n.provider)}. Numbers are computed from the workspace. Follow the sources before acting.</p>` : ""}
    </article>`;
  }
  function digestPanel(setup) {
    const s = cloud.digestSettings;
    const days = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    panel(
      "Weekly digest",
      (setup && s
        ? `<p>Summarizes the past seven days: top and rising capabilities, demand for things on the roadmap or not yet built, and the strongest evidence. With a model connected, it adds a written summary that cites its matches. Runs after the daily scan hour on the chosen day.</p>
      <form id="digestForm" class="stack-form">
      <label class="schedule"><input type="checkbox" name="enabled" ${s.enabled ? "checked" : ""}> Send a weekly digest</label>
      <label>Day (UTC)<select name="day">${days.map((d, i) => `<option value="${i}" ${i === s.day ? "selected" : ""}>${d}</option>`).join("")}</select></label>
      <label>Webhook URL (optional)<input name="webhook" type="password" autocomplete="off" placeholder="${s.webhookHost ? "Saved for " + esc(s.webhookHost) + ". Leave blank to keep." : "https://hooks.slack.com/services/…"}"><small>Slack incoming webhooks and Discord webhooks are formatted for those apps. Other HTTPS endpoints receive the text and the structured digest as JSON. The digest includes source excerpts.</small></label>
      <button class="btn primary">Save digest settings</button></form>
      <div class="buttons">${button("digestNow", "Generate now")}${s.webhookHost ? button("digestSend", "Generate and send") + button("digestUnhook", "Remove webhook") : ""}</div>`
        : "") + digestView(cloud.digest),
    );
    if (!(setup && s)) return;
    const f = $("digestForm");
    f.onsubmit = (e) => {
      e.preventDefault();
      act(
        () =>
          api("digest", {
            enabled: f.elements.enabled.checked,
            day: +f.elements.day.value,
            webhook: f.elements.webhook.value.trim(),
          }),
        () => digestPanel(true),
      );
    };
    const generate = (deliver) =>
      act(
        () => api("digest", { generate: true, deliver }),
        (r) => {
          digestPanel(true);
          $("message").textContent = r.message;
        },
      );
    bind("digestNow", () => generate(false));
    bind("digestSend", () => generate(true));
    bind("digestUnhook", () =>
      act(
        () =>
          api("digest", {
            removeWebhook: true,
            enabled: s.enabled,
            day: s.day,
          }),
        () => digestPanel(true),
      ),
    );
  }
  function suggestionPanel() {
    const list = cloud.suggestions || [];
    const groups = [
      ["new_capability", "New capabilities"],
      ["add_term", "Phrases to add"],
      ["remove_term", "Phrases to remove"],
      ["add_feed", "Feeds to add"],
      ["add_query", "Searches to add"],
      ["remove_signal", "Signals to remove"],
    ];
    const heading = (sg) =>
      ({
        new_capability: esc(sg.capability),
        add_term: "Add “" + esc(sg.term) + "”",
        remove_term: "Remove “" + esc(sg.term) + "”",
        add_feed: "Follow " + esc(sg.term),
        add_query: "Search “" + esc(sg.term) + "”",
        remove_signal:
          "Stop " +
          (sg.kind === "feed" || sg.kind === "link"
            ? "reading "
            : "searching ") +
          "“" +
          esc(sg.term) +
          "”",
      })[sg.type];
    const label = (sg) =>
      sg.type === "new_capability"
        ? esc(sg.product)
        : sg.product
          ? esc(sg.product) + " / " + esc(sg.capability)
          : sg.type === "add_feed"
            ? "New source"
            : "Saved signal";
    const evidence = (sg) =>
      sg.evidence?.length
        ? `<details class="also"><summary>${sg.evidence.length} supporting ${sg.evidence.length === 1 ? "story" : "stories"}</summary>${sg.evidence.map((e) => `<p>${esc(e.source || "")}${e.review ? " · " + esc(e.review) : ""} · ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)}</p>`).join("")}</details>`
        : "";
    const card = (sg, i) =>
      `<article class="candidate"><p>${label(sg)}</p>
      <h3>${heading(sg)}</h3>
      ${sg.type === "new_capability" ? `<p>Phrases: ${esc(sg.term)}</p>` : ""}${sg.type === "add_feed" ? `<p>Feed: ${esc(sg.url)}</p>` : ""}<p>${esc(sg.reason)}</p>${evidence(sg)}
      ${sg.type === "new_capability" ? `<label class="note">Availability<select id="avail${i}"><option value="gap">Needs a new feature</option><option value="roadmap">On the roadmap</option><option value="covered">Exists today</option></select></label>` : ""}
      <div class="buttons">${button("approve" + i, "Approve", true)}${button("reject" + i, "Reject")}</div></article>`;
    panel(
      "Suggestions",
      `<p>Suggestions come from your reviews. Phrases that mostly lead to dismissed matches are flagged for removal. With a proposer model selected, accepted stories your phrases missed suggest new phrases, and recurring themes in unmatched stories suggest new capabilities. Sites with several accepted events suggest feeds, and saved signals that bring nothing useful are flagged. With Brave Search connected, well-evidenced capabilities suggest new searches. Nothing changes until you approve. Rejected suggestions are not shown again. They also run weekly after a scheduled scan.</p>
      <div class="buttons">${button("suggestNow", "Find suggestions")}</div>
      ${
        list.length
          ? groups
              .map(([type, title]) => {
                const items = list
                  .map((sg, i) => [sg, i])
                  .filter(([sg]) => sg.type === type);
                return items.length
                  ? `<h3>${title}</h3>` +
                      items.map(([sg, i]) => card(sg, i)).join("")
                  : "";
              })
              .join("")
          : "<p>No pending suggestions.</p>"
      }`,
    );
    bind("suggestNow", () =>
      act(
        () => api("suggestions", { generate: true }),
        (r) => {
          suggestionPanel();
          $("message").textContent = r.message;
        },
      ),
    );
    list.forEach((sg, i) =>
      ["approved", "rejected"].forEach((decision) =>
        bind((decision === "approved" ? "approve" : "reject") + i, () =>
          act(
            () =>
              api("suggestions", {
                id: sg.id,
                decision,
                availability: $("avail" + i)?.value,
              }),
            suggestionPanel,
          ),
        ),
      ),
    );
  }
  function evalPanel(detail) {
    const runs = cloud.evals || [];
    const o = cloud.options;
    const model = o.provider !== "rules";
    const pct = (v) => (v == null ? "–" : Math.round(v * 100) + "%");
    const line = (m) =>
      `precision ${pct(m.precision)} · recall ${pct(m.recall)} · specificity ${pct(m.specificity)}`;
    const summary = (r, i) =>
      `<article class="candidate"><p>${esc(new Date(r.started).toLocaleString())} · ${esc(r.config.proposer)} → ${esc(r.config.reviewer)} · prompts ${esc(r.config.prompts)} · ${r.config.stories} stories${r.config.reps > 1 ? " × " + r.config.reps : ""}</p>
      ${
        r.status === "running"
          ? `<h3>Running · ${r.progress[0]} of ${r.progress[1]}</h3>`
          : r.status === "failed"
            ? `<h3>Failed</h3><p>${esc(r.error)}</p>`
            : `<h3>${line(r.metrics)}</h3><p>${r.metrics.pairs} labeled pairs${r.metrics.errors ? ` · <strong>${r.metrics.errors} not scored (errors)</strong>` : ""}${r.config.reps > 1 && r.reps.precision ? ` · precision range ${pct(r.reps.precision.min)}–${pct(r.reps.precision.max)}` : ""}</p>
      <p>Keyword matching: ${line(r.baselines.keywords)}<br>Always match: precision ${pct(r.baselines.always_match.precision)} (share of accepted pairs)</p>
      ${button("evalRows" + i, "Show disagreements")}`
      }</article>`;
    const rows = (r) => {
      const wrong = r.rows.filter((x) => x.error || x.label !== x.predicted);
      return `<h3>Disagreements · ${esc(new Date(r.started).toLocaleString())}</h3>${
        wrong.length
          ? wrong
              .map(
                (x) =>
                  `<article class="candidate"><p>${esc(x.capability)}${r.config.reps > 1 ? " · run " + x.rep : ""}</p><h3>${x.error ? "Not scored" : x.label ? "Missed: team accepted" : "Extra: team dismissed"}</h3>
              <p>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)}</p><p>${esc(x.error || x.reason || "The models proposed nothing for this capability.")}</p></article>`,
              )
              .join("")
          : "<p>The models agreed with every review decision.</p>"
      }`;
    };
    panel(
      "Evaluate prompts",
      `<p>Checks the proposer and reviewer against your team's review decisions. Each reviewed story runs through the current prompts and models with its full catalog. A match the team accepted should be found; one they dismissed should not. Decisions about the story under test are never shown to the models as examples. Errors are reported separately and not scored.</p>
      <p>Run it after changing a prompt or model and compare with earlier runs. For prompt edits not yet deployed, use <code>npm run eval</code> locally (see the agents README).</p>
      ${
        model
          ? `<form id="evalForm" class="stack-form"><label>Stories<input type="number" name="size" min="4" max="50" value="20"></label><label>Runs per story<input type="number" name="reps" min="1" max="3" value="1"><small>More runs show how much results vary. Uses up to two model calls per story per run, with your provider's usage fees.</small></label><button class="btn primary">Start evaluation</button></form>`
          : "<p>Select a proposer and reviewer model under Models and schedule first.</p>"
      }
      <div class="buttons">${button("evalRefresh", "Refresh")}</div>
      ${detail ? rows(detail) : ""}
      ${runs.map(summary).join("") || "<p>No evaluations yet.</p>"}`,
    );
    bind("evalRefresh", () =>
      act(
        async () => ({}),
        () => evalPanel(),
      ),
    );
    const f = $("evalForm");
    if (f)
      f.onsubmit = (e) => {
        e.preventDefault();
        act(
          () =>
            api("eval", {
              start: true,
              size: +f.elements.size.value,
              reps: +f.elements.reps.value,
            }),
          (r) => {
            evalPanel();
            $("message").textContent = r.message + " Refresh to see progress.";
          },
        );
      };
    runs.forEach((r, i) =>
      bind("evalRows" + i, () =>
        act(
          () => api("eval", { id: r.id }),
          (full) => evalPanel(full),
        ),
      ),
    );
  }
  function historyPanel() {
    panel(
      "News inbox and activity",
      `<h3>Recent activity</h3>${cloud.history.map((h) => `<p>${esc(new Date(h.happened).toLocaleString())} · ${esc(h.note)}</p>`).join("") || "<p>No runs yet.</p>"}<h3>Recent news</h3>${cloud.stories.map((s) => `<p>${esc(s.source)} · ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}</p>`).join("") || "<p>No news collected yet.</p>"}`,
    );
  }
  function launch() {
    $("setup").replaceChildren();
    $("app").hidden = false;
    brand();
    const mode = $("mode"),
      readonly = !!snapshot || cloud?.role === "viewer";
    if (demo) {
      mode.innerHTML =
        "<strong>Demo</strong> Fictional data · Changes disappear on exit";
      $("manage").textContent = "Exit demo";
      $("manage").classList.add("primary");
      bind("manage", () => {
        location.replace(location.pathname);
      });
    } else if (snapshot) {
      mode.textContent = "Private snapshot · Read only";
      $("manage").hidden = true;
    } else {
      mode.innerHTML =
        button("pending", "Review matches · " + pending().length, true) +
        " " +
        button("inbox", "News inbox");
      bind("pending", review);
      bind("inbox", historyPanel);
      bind("manage", manage);
    }
    const items = demo
      ? demoEntries()
      : cloud?.matches.filter((m) => m.review === "accepted") || [];
    window.startMap(snapshot || compile(items), {
      demo,
      readonly,
      download,
      votes: state.votes,
      signals: state.signals,
      ticketTargets: readonly || demo ? [] : cloud?.ticketTargets || [],
      ask:
        cloud && !demo && !snapshot
          ? async (question) => {
              try {
                return await api("ask", { question });
              } catch (e) {
                return { error: e.message };
              }
            }
          : null,
      async createTicket(id, system) {
        try {
          const r = await api("ticket", { id, system });
          return r.ticket;
        } catch (e) {
          alert(e.message);
          return null;
        }
      },
      async vote(id, value) {
        try {
          if (!demo) await api("vote", { id, value });
          state.votes[id] = value;
          return true;
        } catch (e) {
          alert(e.message);
          return false;
        }
      },
      async saveSignal(s) {
        try {
          state.signals.push(demo ? s : (await api("signal", s)).item);
          return true;
        } catch (e) {
          alert(e.message);
          return false;
        }
      },
      async removeSignal(i) {
        try {
          if (!demo)
            await api("signal", { id: state.signals[i].id, remove: true });
          state.signals.splice(i, 1);
          return true;
        } catch (e) {
          alert(e.message);
          return false;
        }
      },
    });
    if (
      cloud &&
      admin() &&
      !cloud.catalog.length &&
      !location.hash.includes("sources") &&
      !location.search
    )
      manage();
  }
  if (snapshot) launch();
  else if (hosted) refresh().then(launch).catch(landing);
  else landing();
})();
