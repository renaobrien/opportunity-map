// Render rankings, source evidence and filtered exports from a normalized map.
// The workspace supplies the data and handles votes and saved signals.
window.startMap = function (DATA, workspace) {
  "use strict";

  var DAYS = (DATA.days || []).slice().sort(function (a, b) {
    return a.date < b.date ? 1 : -1;
  });
  var CAT = DATA.catalog || { capabilities: [], gaps: [], themes: [] },
    CONN = DATA.connections || [];
  var CAPS = {};
  (CAT.capabilities || []).forEach(function (c) {
    CAPS[c.id] = c;
  });
  var GAPS = {};
  (CAT.gaps || []).forEach(function (g) {
    GAPS[g.id] = g;
  });
  var THEMES = CAT.themes || [];
  var ECO = DATA.ecosystem || null,
    PROD = DATA.product || null;
  // Plain English for each code-set label. KIND3 groups them for the charts and tiles.
  var KIND3 = {
    they_lead: "first",
    race: "first",
    head_to_head: "both",
    demand: "need",
  };
  var K3NAME = {
    first: "They shipped first",
    both: "Both ship it",
    need: "Shows a need",
  };
  var K3TIP = {
    first:
      "Someone else shipped or announced what one of our capabilities does, and ours is not released yet.",
    both: "Someone else now offers what one of our capabilities does, and ours is available too.",
    need: "A rule, standard, study or incident that shows buyers need what one of our capabilities does.",
  };
  var STATP = {
    released: "available",
    in_progress: "still in progress",
    planned: "only planned",
    unknown: "not confirmed as shipped",
  };
  var OPPILL = {
    covered: ["cov", "Works with what we ship today"],
    roadmap: ["road", "Needs roadmap work"],
    gap: ["gapp", "Needs something new"],
  };
  var ELAB = {
    they_lead: "They lead",
    demand: "Demand signal",
    race: "Both building",
    head_to_head: "Head to head",
    adjacent: "No direct overlap",
  };
  var ETIP = {
    they_lead:
      "Someone ships it (available or in preview). Our capability it touches is in progress, planned or of unknown status.",
    demand:
      "A policy, standard, research finding or incident that creates a need one of our capabilities meets.",
    race: "Someone announced it but it is not available, and our capability is not released either.",
    head_to_head: "Someone ships it and our capability is released.",
    adjacent:
      "A real event with no our products capability it touches directly.",
  };
  var ECLS = {
    they_lead: "lead",
    demand: "hyp",
    race: "roadmap",
    head_to_head: "covered",
    adjacent: "",
  };
  var ERANK = {
    they_lead: 4,
    demand: 3,
    race: 2,
    head_to_head: 1,
    adjacent: 0,
    "": -1,
  };
  var ETYPE = {
    product_launch: "Launch",
    feature_release: "Feature release",
    open_source_release: "Open source release",
    partnership: "Partnership",
    funding: "Funding",
    acquisition: "Acquisition",
    standard_or_spec: "Standard or spec",
    policy_or_regulation: "Policy or regulation",
    research: "Research",
    incident: "Incident",
    other: "Other",
  };
  var SHIP = {
    generally_available: "available now",
    preview: "preview",
    announced: "announced, not available",
    not_stated: "",
  };
  var PRODUCTS = [];
  (CAT.capabilities || []).forEach(function (c) {
    if (PRODUCTS.indexOf(c.product) < 0) PRODUCTS.push(c.product);
  });
  var KIND = {
    product_or_offering: "Product or offering",
    product_initiative: "Product initiative",
    go_to_market: "Go-to-market",
  };
  var LAB = { covered: "Exists today", roadmap: "Roadmap", gap: "Gap" };
  var LABTIP = {
    covered:
      "Every capability it relies on is released and no new feature is named.",
    roadmap: "Needs work that is in progress or planned.",
    gap: "Needs a new feature, or relies on a capability whose status no meeting states.",
  };
  var NEXT = {
    investigate: "Investigate",
    prototype: "Prototype",
    develop_story: "Develop a story",
    propose_feature: "Propose a feature",
    pass: "Pass",
  };
  var DEV = ["prototype", "develop_story", "propose_feature"];
  var SRCKIND = {
    lab_disclosure: "Lab disclosure",
    incident_database: "Incident database",
    vulnerability_catalog: "Vulnerability catalog",
    security_news: "Security news",
    business_news: "Business news",
    research: "Research",
    policy: "Policy",
    competitor: "Competitor",
    customer_problem: "Customer problem",
    team_signal: "Team signal",
    search: "Web search",
  };
  var SEV = { critical: 4, high: 3, medium: 2, low: 1 };
  var STATUS = {
    ok: "Loaded",
    quiet: "Loaded, nothing new",
    stale: "Stale",
    failed: "Failed",
    not_connected: "Not connected",
    inactive: "Inactive, not searched",
    skipped: "Not searched this run",
  };
  var TREND_MIN_DAYS = 7;
  var st = {
    ef: {},
    day: 0,
    period: "day",
    view: "home",
    f: {
      label: "",
      kind: "",
      src: "",
      theme: "",
      product: "",
      checked: false,
      mine: false,
      stage: "",
    },
    hl: "",
  };
  var team = {
    votes: { local: workspace.votes },
    flags: {},
    fits: {},
    opps: {},
    me: "local",
    names: {},
    canWrite: true,
  };
  var $ = function (id) {
    return document.getElementById(id);
  };
  function uniq(a) {
    return a
      .filter(function (x, i) {
        return x && a.indexOf(x) === i;
      })
      .sort();
  }
  function filterBar(id, sels) {
    return (
      '<div class="filters"><input type="search" id="fq-' +
      id +
      '" data-fl="' +
      id +
      '" placeholder="Filter" aria-label="Filter">' +
      sels
        .map(function (x) {
          return (
            '<select data-fl="' +
            id +
            '" data-fk="' +
            x[0] +
            '" aria-label="' +
            esc(x[1]) +
            '"><option value="">' +
            esc(x[1]) +
            "</option>" +
            x[2]
              .map(function (v) {
                return "<option>" + esc(v) + "</option>";
              })
              .join("") +
            "</select>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function applyFilter(id) {
    var q = (($("fq-" + id) || {}).value || "").toLowerCase(),
      sels = document.querySelectorAll('select[data-fl="' + id + '"]'),
      box = $("f-" + id);
    if (!box) return;
    Array.prototype.forEach.call(
      box.querySelectorAll("[data-fstat],[data-fprod],[data-fkind]"),
      function (r) {
        var ok = !q || r.textContent.toLowerCase().indexOf(q) >= 0;
        Array.prototype.forEach.call(sels, function (sl) {
          if (sl.value && r.getAttribute("data-" + sl.dataset.fk) !== sl.value)
            ok = false;
        });
        r.hidden = !ok;
      },
    );
  }
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.fl) applyFilter(t.dataset.fl);
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.fl) applyFilter(t.dataset.fl);
  });
  // Display text: no markdown marks or dashes from source text. The saved quote stays exact for the checks.
  function clean(s) {
    return /^https?:/.test(s)
      ? s
      : s
          .replace(/\*\*|__|`/g, "")
          .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, "$1 to $2")
          .replace(/\s+[\u2013\u2014]\s+/g, ": ")
          .replace(/[\u2013\u2014]/g, ", ");
  }
  function esc(s) {
    s = clean(String(s == null ? "" : s));
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function frag(url, q) {
    if (!url || !q) return url;
    var w = q.trim().split(/\s+/).slice(0, 8).join(" ");
    return url.split("#")[0] + "#:~:text=" + encodeURIComponent(w);
  }
  function fmt(d) {
    return new Date(d + "T12:00:00").toLocaleDateString("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  function plural(n, w, ws) {
    return n + " " + (n === 1 ? w : ws || w + "s");
  }
  function each(sel, fn) {
    Array.prototype.forEach.call(document.querySelectorAll(sel), fn);
  }
  function blank(f) {
    Object.keys(f).forEach(function (k) {
      f[k] = typeof f[k] === "boolean" ? false : "";
    });
  }

  function applyTheme(t) {
    t = t || document.documentElement.getAttribute("data-theme");
    if (t) document.documentElement.setAttribute("data-theme", t);
    var dark = t
      ? t === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    $("theme").textContent = dark ? "Light" : "Dark";
  }
  applyTheme();
  $("theme").onclick = function () {
    var cur =
      document.documentElement.getAttribute("data-theme") ||
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    var n = cur === "dark" ? "light" : "dark";
    applyTheme(n);
  };

  // ---- period: the day picked plus, for week and year, the earlier runs in that span
  function anchor() {
    return DAYS[st.day] || null;
  }
  function periodDays() {
    var a = anchor();
    if (!a) return [];
    if (st.period === "day") return [a];
    var end = new Date(a.date + "T12:00:00"),
      start = new Date(end);
    if (st.period === "week") start.setDate(end.getDate() - 6);
    else start = new Date(end.getFullYear() + "-01-01T12:00:00");
    return DAYS.filter(function (d) {
      var t = new Date(d.date + "T12:00:00");
      return t >= start && t <= end;
    });
  }
  var _cache = { key: "", items: [] };
  function pItems() {
    var ds = periodDays(),
      key = st.period + "|" + st.day;
    if (_cache.key === key) return _cache.items;
    var seen = {},
      out = [];
    ds.forEach(function (d) {
      d.items.forEach(function (it) {
        var k = DATA.manual ? it.id : it.url || it.id;
        if (seen[k]) return;
        seen[k] = 1;
        out.push(Object.assign({}, it, { _day: d }));
      });
    });
    _cache = { key: key, items: out };
    return out;
  }
  function allOps() {
    var out = [],
      seen = {};
    pItems().forEach(function (it) {
      (it.opportunities || []).forEach(function (o) {
        if (seen[o.id]) return;
        seen[o.id] = 1;
        out.push({ op: o, item: it });
      });
    });
    return out;
  }
  function dayOf(it) {
    return (it && it._day) || anchor() || {};
  }
  function srcMeta(it, name) {
    var m = (dayOf(it).sources || []).filter(function (x) {
      return x.name === name;
    })[0];
    return m || {};
  }
  function srcKindsOf(it) {
    return it.sources.map(function (s) {
      return (
        srcMeta(it, s.source).kind ||
        (s.source === "Submitted link" ? "team_signal" : "")
      );
    });
  }

  // ---- team state
  function tally(id) {
    var up = 0,
      down = 0;
    Object.keys(team.votes).forEach(function (u) {
      var v = (team.votes[u] || {})[id];
      if (v === 1) up++;
      else if (v === -1) down++;
    });
    return { up: up, down: down, net: up - down };
  }
  function flagsFor(id) {
    var c = {},
      n = 0;
    Object.keys(team.flags).forEach(function (u) {
      ((team.flags[u] || {})[id] || []).forEach(function (f) {
        c[f] = (c[f] || 0) + 1;
        n++;
      });
    });
    c._n = n;
    return c;
  }
  function fitsFor(id) {
    var c = {};
    Object.keys(team.fits).forEach(function (u) {
      var f = (team.fits[u] || {})[id];
      if (f) c[f] = (c[f] || 0) + 1;
    });
    return c;
  }
  function stateOf(id) {
    return team.opps[id] || {};
  }
  function isDev(o) {
    var s = stateOf(o.id);
    return (
      !!s.owner &&
      DEV.indexOf(s.next_step) >= 0 &&
      tally(o.id).net > 0 &&
      !flagsFor(o.id)._n
    );
  }
  function reached(o, stage) {
    if (stage === "supports") return tally(o.id).net > 0;
    if (stage === "owner") return !!stateOf(o.id).owner;
    if (stage === "dev") return isDev(o);
    return true;
  }
  function fitOf(o) {
    var d = (o.verification && o.verification.details) || [];
    var caps = d.filter(function (v) {
      return v.id !== "gap" && !v.error;
    });
    if (!caps.length) return "";
    if (
      caps.some(function (v) {
        return v.addresses;
      })
    )
      return "direct";
    if (
      caps.some(function (v) {
        return v.supports_claim;
      })
    )
      return "indirect";
    return "";
  }
  function productsOf(o) {
    return o.products && o.products.length ? o.products : ["No product cited"];
  }
  function themesOf(o) {
    return (o.themes || []).map(function (t) {
      return t.id;
    });
  }

  function passes(x) {
    var o = x.op,
      it = x.item,
      f = st.f,
      q = $("q").value.toLowerCase().trim();
    if (f.label && o.label !== f.label) return false;
    if (f.kind && o.kind !== f.kind) return false;
    if (f.checked && o.check !== "confirmed") return false;
    if (f.mine && stateOf(o.id).owner !== team.me) return false;
    if (f.src && srcKindsOf(it).indexOf(f.src) < 0) return false;
    if (f.theme && themesOf(o).indexOf(f.theme) < 0) return false;
    if (f.product && productsOf(o).indexOf(f.product) < 0) return false;
    if (f.stage && !reached(o, f.stage)) return false;
    if (q) {
      var names = o.capability_ids
        .map(function (i) {
          return CAPS[i] ? CAPS[i].name : i;
        })
        .join(" ");
      if (
        (
          it.title +
          " " +
          o.application +
          " " +
          o.how +
          " " +
          (o.new_feature || "") +
          " " +
          o.buyer_segment +
          " " +
          names +
          " " +
          it.sources
            .map(function (s) {
              return s.source;
            })
            .join(" ")
        )
          .toLowerCase()
          .indexOf(q) < 0
      )
        return false;
    }
    return true;
  }
  function setFilter(patch, view) {
    $("q").value = "";
    blank(st.f);
    Object.keys(patch).forEach(function (k) {
      st.f[k] = patch[k];
    });
    st.view = view || "opps";
    render();
    window.scrollTo({ top: 0 });
  }

  // ---- header and insight band
  function drawHead() {
    var a = anchor(),
      ds = periodDays(),
      ops = allOps(),
      items = pItems();
    $("period").innerHTML = [
      ["day", "Day"],
      ["week", "Week"],
      ["year", "Year"],
    ]
      .map(function (p) {
        return (
          '<button data-p="' +
          p[0] +
          '" aria-pressed="' +
          (st.period === p[0]) +
          '">' +
          p[1] +
          "</button>"
        );
      })
      .join("");
    each("#period button", function (b) {
      b.onclick = function () {
        st.period = b.dataset.p;
        _cache.key = "";
        render();
      };
    });
    if (!a) {
      $("ppGrid").innerHTML = '<p class="empty-h">No runs yet.</p>';
      return;
    }
    var srcs = a.sources || [];
    var failed = srcs.filter(function (s) {
      return (s.status || (s.ok ? "ok" : "failed")) === "failed";
    });
    var nc = srcs.filter(function (s) {
      return s.status === "not_connected";
    }).length;
    var ns = srcs.filter(function (s) {
      return (
        s.type === "search" &&
        (s.status === "inactive" || s.status === "skipped")
      );
    }).length;
    $("warn").innerHTML = ""; // failed sources are on the fix list (drawFix)
    var withOps = items.filter(function (i) {
      return (i.opportunities || []).length;
    }).length;
    $("daySub").innerHTML =
      esc(
        plural(ops.length, "opportunity", "opportunities") +
          " from " +
          plural(withOps, "source") +
          (st.period === "day" ? "" : " over " + plural(ds.length, "run day")) +
          " · " +
          plural(srcs.length, "source") +
          " listed, " +
          failed.length +
          " failed, " +
          nc +
          " not connected" +
          (ns
            ? ", " +
              ns +
              (ns === 1 ? " keyword or topic" : " keywords and topics") +
              " not searched"
            : "") +
          ".",
      ) + ' <a href="#" data-go="sources">Sources</a>';
    each('[data-go="sources"]', function (l) {
      l.onclick = function (e) {
        e.preventDefault();
        st.view = "sources";
        render();
        window.scrollTo({
          top: document.querySelector("main").offsetTop - 8,
          behavior: "smooth",
        });
      };
    });
    drawProducts(ops);
    drawNeeds(ops);
    drawTrend();
    wireMore();
    drawToday(ops, srcs, failed.length);
  }
  function ecoEvents() {
    return ECO
      ? (ECO.events || [])
          .filter(function (e) {
            return e.is_event;
          })
          .sort(function (a, b) {
            return (
              ERANK[b.label] - ERANK[a.label] ||
              (b.check === "checked") - (a.check === "checked") ||
              ((b.published || "") > (a.published || "") ? 1 : -1)
            );
          })
      : [];
  }
  function prodChanges() {
    return PROD
      ? (PROD.updates || []).filter(function (u) {
          return u.checked && u.changes;
        })
      : [];
  }
  function goView(v) {
    st.view = v;
    render();
    window.scrollTo({ top: 0 });
  }
  // One horizontal bar chart: rows of {label, attr, parts:{key:n}}; keys in fixed order, each with a color var and name.
  function hbars(rows, keys, opts) {
    opts = opts || {};
    var mx = Math.max.apply(
      null,
      [1].concat(
        rows.map(function (r) {
          return keys.reduce(function (a, k) {
            return a + (r.parts[k[0]] || 0);
          }, 0);
        }),
      ),
    );
    var body = rows
      .map(function (r) {
        var tot = keys.reduce(function (a, k) {
          return a + (r.parts[k[0]] || 0);
        }, 0);
        var segs = keys
          .filter(function (k) {
            return r.parts[k[0]];
          })
          .map(function (k) {
            return (
              '<span class="s" style="width:' +
              (r.parts[k[0]] / tot) * 100 +
              "%;background:var(--" +
              k[1] +
              ')"></span>'
            );
          })
          .join("");
        var tip = keys
          .filter(function (k) {
            return r.parts[k[0]];
          })
          .map(function (k) {
            return r.parts[k[0]] + " " + k[2].toLowerCase();
          })
          .join(", ");
        return (
          "<" +
          (r.attr ? "button" : "div") +
          ' class="hbrow" ' +
          (r.attr || "") +
          ' data-tip="' +
          esc(r.label + ": " + tip) +
          '"><span class="nm">' +
          esc(r.label) +
          '</span><span class="track" style="background:none;width:' +
          (tot / mx) * 100 +
          '%">' +
          segs +
          '</span><span class="v">' +
          tot +
          "</span></" +
          (r.attr ? "button" : "div") +
          ">"
        );
      })
      .join("");
    var leg =
      keys.length > 1
        ? '<div class="legend">' +
          keys
            .map(function (k) {
              return (
                '<span><span class="sw" style="background:var(--' +
                k[1] +
                ')"></span>' +
                esc(k[2]) +
                "</span>"
              );
            })
            .join("") +
          "</div>"
        : "";
    return (
      (body ||
        '<p class="note">' + esc(opts.empty || "Nothing yet.") + "</p>") + leg
    );
  }
  var PAGES = [
    ["home", "Overview"],
    ["eco", "AI news"],
    ["opps", "Opportunities"],
    ["caps", "Capabilities"],
    ["sources", "Sources"],
    ["conn", "Connections"],
  ];
  PAGES = PAGES.filter(function (p) {
    return (p[0] !== "conn" || CONN.length) && (p[0] !== "eco" || ECO);
  });
  var OPPVIEWS = ["opps", "supports", "ready", "features"];
  function pageOf(v) {
    return OPPVIEWS.indexOf(v) >= 0 ? "opps" : v;
  }
  var HASH = {
    home: "overview",
    eco: "ai-news",
    opps: "opportunities",
    caps: "capabilities",
    sources: "sources",
    conn: "not-connected",
  };
  function fromHash() {
    var h = (location.hash || "").slice(1);
    var k = Object.keys(HASH).filter(function (x) {
      return HASH[x] === h;
    })[0];
    return PAGES.some(function (p) {
      return p[0] === k;
    })
      ? k
      : "home";
  }
  function drawNav() {
    var pg = pageOf(st.view);
    $("pnav").innerHTML = PAGES.map(function (p) {
      return (
        '<a href="#' +
        HASH[p[0]] +
        '" data-page="' +
        p[0] +
        '"' +
        (pg === p[0] ? ' aria-current="page"' : "") +
        ">" +
        p[1] +
        "</a>"
      );
    }).join("");
    each("[data-page]", function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        st.view = a.dataset.page;
        history.replaceState(null, "", "#" + HASH[a.dataset.page]);
        render();
        window.scrollTo({ top: 0 });
      };
    });
  }
  function pageHead(t, sub) {
    return (
      '<div class="ptitle"><h2>' +
      esc(t) +
      "</h2>" +
      (sub ? "<p>" + sub + "</p>" : "") +
      "</div>"
    );
  }
  function oppCharts() {
    var ops = allOps(),
      by = {},
      th = {};
    ops.forEach(function (x) {
      productsOf(x.op).forEach(function (p) {
        by[p] = by[p] || { covered: 0, roadmap: 0, gap: 0 };
        by[p][x.op.label] = (by[p][x.op.label] || 0) + 1;
      });
      var t = themesOf(x.op);
      (t.length ? t : ["_none"]).forEach(function (k) {
        th[k] = (th[k] || 0) + 1;
      });
    });
    var rows = Object.keys(by)
      .map(function (p) {
        return {
          label: p,
          attr: 'data-op-prod="' + esc(p) + '"',
          parts: by[p],
        };
      })
      .sort(function (a, b) {
        return (
          b.parts.covered +
          b.parts.roadmap +
          b.parts.gap -
          (a.parts.covered + a.parts.roadmap + a.parts.gap)
        );
      });
    var trows = Object.keys(th)
      .map(function (k) {
        return {
          label: tname(k),
          attr: k === "_none" ? "" : 'data-op-theme="' + esc(k) + '"',
          parts: { n: th[k] },
        };
      })
      .sort(function (a, b) {
        return b.parts.n - a.parts.n;
      });
    return (
      '<div class="mcharts"><div class="mpanel"><h3>Opportunities by product</h3><div class="hb">' +
      hbars(rows, [
        ["covered", "s-cov", "Works with what we ship today"],
        ["roadmap", "s-road", "Needs roadmap work"],
        ["gap", "s-gap", "Needs something new"],
      ]) +
      "</div></div>" +
      '<div class="mpanel"><h3>Opportunities by problem</h3><div class="hb">' +
      hbars(trows, [["n", "accent-ink", "Opportunities"]]) +
      "</div></div></div>"
    );
  }
  function capChart() {
    var by = {};
    (CAT.capabilities || []).forEach(function (c) {
      by[c.product] = by[c.product] || {
        released: 0,
        in_progress: 0,
        planned: 0,
        unknown: 0,
      };
      by[c.product][c.status]++;
    });
    var rows = Object.keys(by)
      .map(function (p) {
        return { label: p, parts: by[p] };
      })
      .sort(function (a, b) {
        var t = function (r) {
          return (
            r.parts.released +
            r.parts.in_progress +
            r.parts.planned +
            r.parts.unknown
          );
        };
        return t(b) - t(a);
      });
    return (
      '<div class="mpanel"><h3>' +
      esc((CAT.capabilities || []).length) +
      ' capabilities by product and status</h3><p class="sub">List of ' +
      esc(fmt((CAT.snapshot || {}).as_of || "1970-01-01")) +
      '</p><div class="hb static">' +
      hbars(rows, [
        ["released", "s-cov", "Released"],
        ["in_progress", "s-prog", "In progress"],
        ["planned", "s-road", "Planned"],
        ["unknown", "s-gap", "Unknown"],
      ]) +
      "</div></div>"
    );
  }
  function held(e) {
    return (e.overlaps || []).filter(function (o) {
      return o.holds;
    });
  }
  function lead(e) {
    var h = held(e);
    return (
      h.slice().sort(function (a, b) {
        return ERANK[b.label] - ERANK[a.label];
      })[0] || null
    );
  }
  function k3(e) {
    return e.check === "checked" && e.label ? KIND3[e.label] || "" : "";
  }
  function headline(e) {
    var o = lead(e),
      k = k3(e);
    if (!o || !k) return e.title;
    var cap = o.capability,
      who = e.actor || "Someone";
    if (e.label === "they_lead")
      return (
        who +
        " shipped what our " +
        cap +
        " does. Ours is " +
        STATP[o.product_status] +
        "."
      );
    if (e.label === "race")
      return (
        who + " announced what our " + cap + " does. Neither is available yet."
      );
    if (e.label === "head_to_head")
      return (
        who + " now offers what our " + cap + " does. Ours is available too."
      );
    return "Shows demand for our " + cap + ".";
  }
  function pill(k) {
    return (
      '<span class="pill ' +
      k +
      '" data-tip="' +
      esc(K3TIP[k] || "") +
      '"><i></i>' +
      esc(K3NAME[k] || "") +
      "</span>"
    );
  }
  function tileEvent(e) {
    var o = lead(e);
    return (
      '<button class="tile" data-ev="' +
      esc(e.id) +
      '">' +
      pill(k3(e)) +
      '<span class="hd">' +
      esc(headline(e)) +
      '</span><span class="sm">' +
      esc(e.title) +
      '</span><span class="ft">' +
      esc(e.actor) +
      (o ? " · " + esc(o.product) : "") +
      (e.published ? " · " + esc(fmt(e.published.slice(0, 10))) : "") +
      "</span></button>"
    );
  }
  function tileOpp(x) {
    var o = x.op,
      pl = OPPILL[o.label] || ["", ""];
    return (
      '<button class="tile" data-goto="' +
      esc(o.id) +
      '"><span class="pill ' +
      pl[0] +
      '"><i></i>' +
      esc(pl[1]) +
      '</span><span class="hd">' +
      esc(o.application) +
      '</span><span class="sm">From: ' +
      esc(x.item.title) +
      '</span><span class="ft">' +
      esc(productsOf(o).join(", ")) +
      " · opportunity</span></button>"
    );
  }
  function tileRising(c) {
    var last = (c.signals || []).slice().sort(function (a, b) {
      return a.date < b.date ? 1 : -1;
    })[0];
    return (
      '<button class="tile" data-rise="' +
      esc(c.id) +
      '"><span class="pill prise"><i></i>Rising · ' +
      delta(c) +
      ' this week</span><span class="hd">' +
      esc(c.name) +
      '</span><span class="sm">' +
      esc(velocityLabel(c)) +
      (last ? ". Latest: " + esc(last.title) : "") +
      '</span><span class="ft">' +
      esc(c.product) +
      " · " +
      spark(c.weeks, 48, 12) +
      "</span></button>"
    );
  }
  function tileDrift(u) {
    var c = CAPS[u.capability_id] || {};
    return (
      '<button class="tile" data-drift="' +
      esc(u.capability_id) +
      '"><span class="pill pdrift"><i></i>Our list is out of date</span><span class="hd">' +
      esc(c.name || u.capability_id) +
      " has shipped. Our list still says " +
      esc(STATP[u.current_status] || u.current_status) +
      '.</span><span class="sm">' +
      esc(u.quote) +
      '</span><span class="ft">' +
      esc(c.product || "") +
      " · from " +
      esc(u.repo) +
      "</span></button>"
    );
  }
  function hitsByProduct(evs) {
    var m = {};
    evs.forEach(function (e) {
      var k = k3(e);
      if (!k) return;
      var seen = {};
      held(e).forEach(function (o) {
        if (seen[o.product]) return;
        seen[o.product] = 1;
        m[o.product] = m[o.product] || { first: 0, both: 0, need: 0, n: 0 };
        m[o.product][KIND3[o.label]]++;
        m[o.product].n++;
      });
    });
    return Object.keys(m)
      .map(function (p) {
        return { p: p, c: m[p] };
      })
      .sort(function (a, b) {
        return b.c.n - a.c.n;
      });
  }
  // Priority map: one dot per capability. Score, weights and order come from the imported snapshot; the page only draws them.
  var READY = {
    exists: "Exists today",
    roadmap: "On the roadmap",
    unknown: DATA.manual ? "Needs a new feature" : "Status not confirmed",
  };
  function capOf(id) {
    return (CAT.capabilities || []).filter(function (c) {
      return c.id === id;
    })[0];
  }
  function prioCaps() {
    return ((DATA.priority || {}).capabilities || []).map(function (c) {
      var k = capOf(c.id);
      return k
        ? Object.assign({}, c, {
            status: k.status,
            readiness:
              k.status === "released"
                ? "exists"
                : k.status === "in_progress" || k.status === "planned"
                  ? "roadmap"
                  : "unknown",
          })
        : c;
    });
  }
  // Velocity: mentions per week for the eight weeks ending at the anchor date.
  // Live workspaces anchor on today; snapshots on their as-of date.
  var PM_SORT = "mentions";
  function dayNum(d) {
    return Math.floor(
      Date.parse(String(d).slice(0, 10) + "T00:00:00Z") / 864e5,
    );
  }
  function anchorDay() {
    var latest = (DAYS[0] || {}).date;
    return dayNum(
      DATA.anchor || (DATA.priority || {}).as_of || latest || "1970-01-01",
    );
  }
  function withVelocity(cs) {
    var end = anchorDay();
    return cs.map(function (c) {
      var weeks = [0, 0, 0, 0, 0, 0, 0, 0];
      (c.signals || []).forEach(function (s) {
        var k = Math.floor((end - dayNum(s.date)) / 7);
        if (k >= 0 && k < 8) weeks[7 - k]++;
      });
      return Object.assign({}, c, {
        weeks: weeks,
        week: weeks[7],
        prior: weeks[6],
        velocity: weeks[7] - weeks[6],
      });
    });
  }
  function byMomentum(a, b) {
    return b.velocity - a.velocity || b.week - a.week || b.score - a.score;
  }
  function spark(weeks, w, h) {
    var mx = Math.max.apply(null, weeks.concat([1])),
      bw = w / weeks.length;
    return (
      '<svg class="spark" viewBox="0 0 ' +
      w +
      " " +
      h +
      '" width="' +
      w +
      '" height="' +
      h +
      '" aria-hidden="true">' +
      weeks
        .map(function (v, i) {
          var bh = v ? Math.max(2, (v / mx) * h) : 1;
          return (
            '<rect x="' +
            (i * bw + 1) +
            '" y="' +
            (h - bh) +
            '" width="' +
            (bw - 2) +
            '" height="' +
            bh +
            '"' +
            (i === weeks.length - 1 ? ' class="now"' : "") +
            "></rect>"
          );
        })
        .join("") +
      "</svg>"
    );
  }
  function delta(c) {
    var v = c.velocity;
    return (
      '<span class="dv ' +
      (v > 0 ? "up" : v < 0 ? "down" : "flat") +
      '" title="' +
      c.week +
      " in the last 7 days, " +
      c.prior +
      ' in the 7 days before">' +
      (v > 0 ? "+" + v : v < 0 ? "−" + -v : "0") +
      "</span>"
    );
  }
  function velocityLabel(c) {
    return c.week + " this week · " + c.prior + " the week before";
  }
  function drawPriority() {
    var cs = withVelocity(prioCaps()),
      el = $("pm");
    if (PM_SORT === "momentum") cs.sort(byMomentum);
    if (!cs.length) {
      el.innerHTML =
        '<p class="empty-h">No matches yet. Add a capability and a news source in Workspace, then run a scan.</p>';
      $("pmList").innerHTML = "";
      return;
    }
    var mx = Math.max.apply(
      null,
      cs.map(function (c) {
        return c.score;
      }),
    );
    el.innerHTML = "";
    $("pmList").innerHTML =
      '<table class="pmt"><thead><tr><th>#</th><th>Capability</th><th class="pbar-h"></th><th>Status</th><th>Mentions</th><th class="vel-h">7 days</th></tr></thead><tbody>' +
      cs
        .slice(0, 10)
        .map(function (c, i) {
          return (
            '<tr class="an" style="--i:' +
            i +
            '" data-pc="' +
            esc(c.id) +
            '" tabindex="0"><td class="rk' +
            (i < 5 ? " hit" : "") +
            '">' +
            (i + 1) +
            "</td><td><b>" +
            esc(c.name) +
            "</b><span>" +
            esc(c.product) +
            "</span></td>" +
            '<td class="pbar-c"><span class="pbar' +
            (i < 5 ? " hit" : "") +
            '" style="--i:' +
            i +
            ";width:" +
            (c.score / mx) * 100 +
            '%"></span></td><td>' +
            esc(READY[c.readiness]) +
            "</td><td>" +
            c.signals.length +
            '</td><td class="vel" aria-label="' +
            esc(velocityLabel(c)) +
            '">' +
            spark(c.weeks, 48, 16) +
            delta(c) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>";
    each("[data-pmsort]", function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.pmsort === PM_SORT));
      b.onclick = function () {
        PM_SORT = b.dataset.pmsort;
        drawPriority();
      };
    });
    each("[data-pc]", function (b) {
      b.onclick = function () {
        openDrawer(drawerPriority(b.dataset.pc));
      };
      b.onkeydown = function (e) {
        if (e.key === "Enter") b.onclick();
      };
    });
  }
  function drawerPriority(id) {
    var c = withVelocity(prioCaps()).filter(function (x) {
      return x.id === id;
    })[0];
    if (!c) return "";
    return (
      '<span class="pill">' +
      esc(READY[c.readiness]) +
      "</span><h2>" +
      esc(c.name) +
      '</h2><div class="meta"><b>' +
      esc(c.product) +
      "</b><span>" +
      esc(c.id) +
      "</span></div>" +
      '<div class="velo"><h4>Last 8 weeks</h4>' +
      spark(c.weeks, 240, 48) +
      "<p>" +
      esc(velocityLabel(c)) +
      " " +
      delta(c) +
      "</p></div>" +
      '<div><h4>Mentions</h4><div class="meet">' +
      c.signals
        .slice()
        .sort(function (a, b) {
          return a.date < b.date ? 1 : -1;
        })
        .map(function (s) {
          return (
            '<div class="m"><span class="st2">' +
            esc(s.kind_text) +
            " · " +
            esc(fmt(s.date)) +
            '</span><b><a href="' +
            esc(s.url) +
            '" target="_blank" rel="noopener">' +
            esc(s.title) +
            "</a></b></div>"
          );
        })
        .join("") +
      "</div></div>"
    );
  }
  var pmT;
  window.addEventListener("resize", function () {
    clearTimeout(pmT);
    pmT = setTimeout(function () {
      if (!$("dash").hidden) drawPriority();
    }, 150);
  });
  // Numbers in the stat tiles count up once per render.
  function countUp() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    each(".stat b", function (b) {
      var m = /^(\d+)(.*)$/.exec(b.textContent);
      if (!m) return;
      var to = +m[1],
        rest = m[2],
        t0 = performance.now();
      (function step(t) {
        var k = Math.min(1, (t - t0) / 700),
          e = 1 - Math.pow(1 - k, 3);
        b.textContent = Math.round(to * e) + rest;
        if (k < 1) requestAnimationFrame(step);
      })(t0);
    });
  }
  function drawToday(ops, srcs, nFailed) {
    var ev = ecoEvents(),
      evc = ev.filter(function (e) {
        return e.check === "checked";
      }),
      hits = evc.filter(function (e) {
        return k3(e);
      });
    var chk = ops.filter(function (x) {
        return x.op.check === "confirmed";
      }),
      ch = prodChanges();
    var esrc = ECO
      ? (ECO.sources || []).filter(function (x) {
          return x.type !== "search";
        })
      : [];
    var t = [
      ["opps", String(ops.length), "Opportunities"],
      ["caps", CAT.capabilities.length, "Capabilities"],
      ["sources", srcs.length, "Sources on selected day"],
    ];
    if (ECO) t.push(["eco", hits.length, "News items linked to products"]);
    else
      t.push([
        "gap",
        ops.filter(function (x) {
          return x.op.label === "gap";
        }).length,
        "New features needed",
      ]);
    $("asOf").innerHTML =
      'Ranked by <button type="button" class="pmsort" data-pmsort="mentions">' +
      (DATA.manual ? "mentions" : "score") +
      '</button> · <button type="button" class="pmsort" data-pmsort="momentum">momentum</button>' +
      (DATA.manual
        ? ""
        : " · " + esc(fmt(DATA.priority?.as_of || DAYS[0].date)));
    document.querySelectorAll(".charts").forEach(function (el) {
      el.hidden = !ECO;
    });
    $("kpis").innerHTML = t
      .map(function (x) {
        return (
          '<button class="stat" data-kv="' +
          x[0] +
          '"><b>' +
          esc(x[1]) +
          "</b><span>" +
          esc(x[2]) +
          "</span></button>"
        );
      })
      .join("");
    each("[data-kv]", function (b) {
      b.onclick = function () {
        if (b.dataset.kv === "opps") {
          setFilter({}, "opps");
          return;
        }
        if (b.dataset.kv === "gap") {
          setFilter({ label: "gap" });
          return;
        }
        goView(b.dataset.kv);
      };
    });
    drawPriority();
    // Where today's news touched our products: the items themselves, grouped by product
    var rows = hitsByProduct(evc);
    $("chProd").innerHTML = rows.length
      ? rows
          .map(function (r) {
            var its = hits.filter(function (e) {
              return held(e).some(function (o) {
                return o.product === r.p;
              });
            });
            return (
              '<div class="grp"><button class="grp-h" data-cp="' +
              esc(r.p) +
              '"><span>' +
              esc(r.p) +
              '</span><span class="v">' +
              r.c.n +
              "</span></button>" +
              its
                .map(function (e, i) {
                  return (
                    '<button class="trow an" style="--i:' +
                    i +
                    '" data-ev="' +
                    esc(e.id) +
                    '"><span class="tt">' +
                    esc(headline(e)) +
                    '</span><span class="tm">' +
                    pill(k3(e)) +
                    "<span>" +
                    esc(e.actor || "") +
                    "</span></span></button>"
                  );
                })
                .join("") +
              "</div>"
            );
          })
          .join("")
      : '<p class="empty-h">Nothing checked touched our products.</p>';
    // What happened: one square per checked item, grouped by type; red squares touch our products
    var t_h = function (es) {
      return es.filter(function (e) {
        return k3(e);
      }).length;
    };
    var byT = {};
    evc.forEach(function (e) {
      (byT[e.event_type] = byT[e.event_type] || []).push(e);
    });
    var types = Object.keys(byT).sort(function (a, b) {
        return byT[b].length - byT[a].length;
      }),
      q = 0;
    $("chTypeSub").textContent = ECO
      ? evc.length + " checked items from " + plural(esrc.length, "feed")
      : "";
    $("chType").innerHTML = types.length
      ? '<div class="units">' +
        types
          .map(function (k) {
            var es = byT[k].slice().sort(function (a, b) {
              return (k3(b) ? 1 : 0) - (k3(a) ? 1 : 0);
            });
            return (
              '<div class="urow"><button class="nm" data-ct="' +
              esc(k) +
              '">' +
              esc(ETYPE[k] || k) +
              '</button><span class="sq" data-tip="' +
              esc(
                plural(es.length, "item") +
                  (t_h(es) ? ", " + t_h(es) + " touch our products" : ""),
              ) +
              '">' +
              es
                .map(function (e) {
                  return (
                    '<button class="u' +
                    (k3(e) ? " hit" : "") +
                    '" style="--i:' +
                    q++ +
                    '" data-ev="' +
                    esc(e.id) +
                    '" aria-label="' +
                    esc(e.title) +
                    '"></button>'
                  );
                })
                .join("") +
              "</span></div>"
            );
          })
          .join("") +
        "</div>" +
        '<div class="legend"><span><span class="sw" style="background:var(--accent)"></span>Touches our products</span><span><span class="sw" style="background:var(--bar)"></span>Everything else</span></div>'
      : '<p class="empty-h">Not read yet.</p>';
    each("[data-cp]", function (b) {
      b.onclick = function () {
        st.ef = { product: b.dataset.cp };
        goView("eco");
      };
    });
    each("[data-ct]", function (b) {
      b.onclick = function () {
        st.ef = { type: b.dataset.ct };
        goView("eco");
      };
    });
    each("#chProd [data-ev],#chType [data-ev]", function (b) {
      b.onclick = function () {
        var e = evById(b.dataset.ev);
        if (e) openDrawer(drawerEvent(e));
      };
    });
    // What the checks threw out: a step-down funnel, with what each step removed
    var all = ECO ? ECO.events || [] : [],
      isEv = all.filter(function (e) {
        return e.is_event;
      });
    var steps = [
      ["read", "Pages read", all.length, ""],
      ["event", "Report a real event", isEv.length, "no concrete event"],
      ["checked", "Passed every check", evc.length, "failed a check"],
      ["hit", "Touch our products", hits.length, "no product link"],
    ];
    $("chFunnel").innerHTML =
      ECO && all.length
        ? '<div class="fun">' +
          steps
            .map(function (x, i) {
              var drop = i ? steps[i - 1][2] - x[2] : 0;
              return (
                (drop
                  ? '<button class="drop" data-fun="' +
                    x[0] +
                    '">− ' +
                    drop +
                    " " +
                    esc(x[3]) +
                    "</button>"
                  : "") +
                '<div class="fstep"><span class="nm">' +
                esc(x[1]) +
                '</span><span class="ftrack"><span class="fbar an' +
                (i === steps.length - 1 ? " hit" : "") +
                '" style="--i:' +
                i +
                ";width:" +
                (x[2] / all.length) * 100 +
                '%"></span></span><span class="v">' +
                x[2] +
                "</span></div>"
              );
            })
            .join("") +
          "</div>"
        : '<p class="empty-h">Not read yet.</p>';
    // Links claimed and kept: one square per claimed link
    var cl = {};
    isEv.forEach(function (e) {
      (e.overlaps || []).forEach(function (o) {
        if (o.holds === null || o.holds === undefined) return;
        cl[o.product] = cl[o.product] || { kept: 0, rej: 0 };
        cl[o.product][o.holds ? "kept" : "rej"]++;
      });
    });
    var crow = Object.keys(cl).sort(function (a, b) {
        return cl[b].kept + cl[b].rej - (cl[a].kept + cl[a].rej);
      }),
      r2 = 0;
    $("chClaims").innerHTML = crow.length
      ? '<div class="units">' +
        crow
          .map(function (p) {
            var c = cl[p],
              sq = "",
              j;
            for (j = 0; j < c.kept; j++)
              sq += '<i class="u hit" style="--i:' + r2++ + '"></i>';
            for (j = 0; j < c.rej; j++)
              sq += '<i class="u off" style="--i:' + r2++ + '"></i>';
            return (
              '<div class="urow"><button class="nm" data-claims="' +
              esc(p) +
              '">' +
              esc(p) +
              '</button><span class="sq">' +
              sq +
              '</span><span class="v">' +
              c.kept +
              " of " +
              (c.kept + c.rej) +
              "</span></div>"
            );
          })
          .join("") +
        "</div>" +
        '<div class="legend"><span><span class="sw" style="background:var(--accent)"></span>Kept by the checker</span><span><span class="sw off"></span>Rejected</span></div>'
      : '<p class="empty-h">No links claimed.</p>';
    each("[data-fun]", function (b) {
      b.onclick = function () {
        openDrawer(drawerFunnel(b.dataset.fun));
      };
    });
    each("[data-claims]", function (b) {
      b.onclick = function () {
        openDrawer(drawerClaims(b.dataset.claims));
      };
    });
    countUp();
    // tiles
    var topOps = ops
      .slice()
      .sort(function (a, b) {
        return (
          (SEV[(b.item.severity || {}).level] || 0) -
          (SEV[(a.item.severity || {}).level] || 0)
        );
      })
      .slice(0, 3);
    // Rising capabilities lead, then today's events and opportunities.
    var rising = withVelocity(prioCaps())
      .filter(function (c) {
        return c.velocity > 0;
      })
      .sort(byMomentum)
      .slice(0, 3);
    var tiles = rising
      .map(tileRising)
      .concat(hits.map(tileEvent))
      .concat(ch.map(tileDrift))
      .concat(topOps.slice(0, Math.max(0, 3 - rising.length)).map(tileOpp));
    $("look").innerHTML =
      tiles.join("") || '<p class="empty-h">Nothing yet.</p>';
  }
  // The evidence behind "What the checks threw out": each step lists what it dropped and why.
  function evRow(e, why) {
    return (
      '<div class="m" data-ev="' +
      esc(e.id) +
      '" style="cursor:pointer"><b>' +
      esc(e.title) +
      '</b><span class="st2">' +
      esc((e.sources || []).join(", ")) +
      (e.actor ? " · " + esc(e.actor) : "") +
      "</span>" +
      (why ? "<span>" + esc(why) + "</span>" : "") +
      "</div>"
    );
  }
  function drawerFunnel(step) {
    var all = (ECO && ECO.events) || [],
      h,
      rows;
    if (step === "read") {
      h = [
        "All " + all.length + " pages read",
        "Every page the AI news run fetched in the last 48 hours.",
      ];
      rows = all.map(function (e) {
        return evRow(e, "");
      });
    } else if (step === "event") {
      var x = all.filter(function (e) {
        return !e.is_event;
      });
      h = [x.length + " pages with no concrete event", ""];
      rows = x.map(function (e) {
        return evRow(e, e.summary || (e.why_unchecked || [])[0] || "");
      });
    } else if (step === "checked") {
      var y = all.filter(function (e) {
        return e.is_event && e.check !== "checked";
      });
      h = [y.length + " events that failed a check", ""];
      rows = y.map(function (e) {
        return evRow(e, (e.why_unchecked || []).join(" "));
      });
    } else {
      var z = all.filter(function (e) {
        return e.check === "checked" && !k3(e);
      });
      h = [z.length + " checked events with no product link", ""];
      rows = z.map(function (e) {
        var rj = (e.overlaps || []).filter(function (o) {
          return o.holds === false;
        });
        return evRow(
          e,
          rj.length
            ? "Checker rejected: " +
                rj
                  .map(function (o) {
                    return o.capability + " (" + o.verify_reason + ")";
                  })
                  .join("; ")
            : "No link to one of our capabilities was claimed.",
        );
      });
    }
    return (
      "<h2>" +
      esc(h[0]) +
      "</h2>" +
      (h[1] ? '<p class="note" style="margin:0">' + esc(h[1]) + "</p>" : "") +
      '<div class="meet">' +
      (rows.join("") || '<p class="note">None.</p>') +
      "</div>"
    );
  }
  function drawerClaims(product) {
    var rows = [];
    ((ECO && ECO.events) || []).forEach(function (e) {
      (e.overlaps || []).forEach(function (o) {
        if (o.product === product && o.holds !== null && o.holds !== undefined)
          rows.push({ e: e, o: o });
      });
    });
    rows.sort(function (a, b) {
      return (b.o.holds ? 1 : 0) - (a.o.holds ? 1 : 0);
    });
    return (
      "<h2>" +
      esc(product) +
      ": " +
      rows.filter(function (r) {
        return r.o.holds;
      }).length +
      " of " +
      rows.length +
      ' claimed links kept</h2><div class="meet">' +
      rows
        .map(function (r) {
          return (
            '<div class="m" data-ev="' +
            esc(r.e.id) +
            '" style="cursor:pointer"><span class="pill ' +
            (r.o.holds ? "need" : "") +
            '"><i></i>' +
            (r.o.holds ? "Kept" : "Rejected") +
            "</span><b>" +
            esc(r.o.capability) +
            '</b><span class="st2">' +
            esc(r.e.title) +
            "</span><span><b>Reader:</b> " +
            esc(r.o.how) +
            "</span><span><b>Checker:</b> " +
            esc(r.o.verify_reason) +
            "</span></div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function evById(id) {
    return ((ECO && ECO.events) || []).filter(function (e) {
      return e.id === id;
    })[0];
  }
  function openDrawer(html) {
    $("drBody").innerHTML = html;
    each('#drBody a[href=""]', function (a) {
      a.replaceWith(document.createTextNode(a.textContent));
    });
    $("drawer").hidden = false;
    $("scrim").hidden = false;
    $("drawer").scrollTop = 0;
    $("drX").focus();
    wireCaps($("drBody"));
    Array.prototype.forEach.call(
      $("drBody").querySelectorAll("[data-ev]"),
      function (b) {
        b.onclick = function () {
          var e = evById(b.dataset.ev);
          if (e) openDrawer(drawerEvent(e));
        };
      },
    );
  }
  function closeDrawer() {
    $("drawer").hidden = true;
    $("scrim").hidden = true;
  }
  function drawerEvent(e) {
    var h = held(e),
      rej = (e.overlaps || []).filter(function (o) {
        return o.holds === false;
      }),
      k = k3(e);
    var meet = h
      .map(function (o) {
        return (
          '<div class="m"><b>' +
          esc(o.capability) +
          '</b><span class="st2">' +
          esc(o.product) +
          " · ours is " +
          esc(STATP[o.product_status] || o.product_status) +
          "</span><span>" +
          esc(o.how) +
          "</span></div>"
        );
      })
      .join("");
    return (
      (k
        ? pill(k)
        : e.check === "checked"
          ? '<span class="pill"><i></i>No product link</span>'
          : '<span class="pill gapp"><i></i>Did not pass the checks</span>') +
      "<h2>" +
      esc(headline(e)) +
      "</h2>" +
      '<div class="meta"><b>' +
      esc(e.actor) +
      "</b><span>" +
      esc(ETYPE[e.event_type] || "") +
      "</span>" +
      (SHIP[e.shipped] ? "<span>" + esc(SHIP[e.shipped]) + "</span>" : "") +
      (e.published
        ? "<span>" + esc(fmt(e.published.slice(0, 10))) + "</span>"
        : "") +
      "<span>" +
      esc((e.sources || []).join(", ")) +
      "</span>" +
      (e.submitted ? '<span class="tag hyp">added by the team</span>' : "") +
      "</div>" +
      '<div><h4>What happened</h4><p style="margin:0">' +
      esc(e.summary || "") +
      '</p><p style="margin:8px 0 0"><a href="' +
      esc(e.url) +
      '" target="_blank" rel="noopener">' +
      esc(e.title) +
      "</a></p></div>" +
      (meet
        ? '<div><h4>Where it meets our products</h4><div class="meet">' +
          meet +
          "</div></div>"
        : "") +
      (e.quote
        ? '<div><h4>From the page</h4><p class="quote"><a href="' +
          esc(frag(e.url, e.quote)) +
          '" target="_blank" rel="noopener">' +
          esc(e.quote) +
          "</a></p></div>"
        : "") +
      (rej.length
        ? '<details class="oos"><summary>' +
          plural(rej.length, "link") +
          " the checker rejected</summary><ul>" +
          rej
            .map(function (o) {
              return (
                "<li><b>" +
                esc(o.capability) +
                "</b>: " +
                esc(o.verify_reason) +
                "</li>"
              );
            })
            .join("") +
          "</ul></details>"
        : "") +
      receiptsEvent(e) +
      '<span class="pill"><i></i>Hypothesis, not tested</span>'
    );
  }
  function drawerDrift(id) {
    var u = prodChanges().filter(function (x) {
      return x.capability_id === id;
    })[0];
    if (!u) return "";
    var c = CAPS[id] || {};
    return (
      '<span class="pill pdrift"><i></i>Our list is out of date</span><h2>' +
      esc(c.name || id) +
      " has shipped. Our list still says " +
      esc(STATP[u.current_status] || u.current_status) +
      ".</h2>" +
      '<div class="meta"><b>' +
      esc(c.product || "") +
      "</b><span>checked " +
      esc(fmt(PROD.date)) +
      "</span></div>" +
      '<div><h4>What the repository says</h4><p class="quote"><a href="' +
      esc(u.url) +
      '" target="_blank" rel="noopener">' +
      esc(u.quote) +
      '</a></p><p class="note">' +
      esc(u.repo) +
      ", " +
      esc(u.file) +
      "</p></div>" +
      '<div><h4>What our list says</h4><p style="margin:0">' +
      esc(c.does || "") +
      '</p><p class="note">Status ' +
      esc(u.current_status.replace("_", " ")) +
      ". Source: " +
      esc(c.source || "") +
      "</p></div>"
    );
  }
  function tname(t) {
    if (t === "_none") return "No problem theme matched";
    var th = THEMES.filter(function (x) {
      return x.id === t;
    })[0];
    return th ? th.name : t;
  }
  function byProduct(ops) {
    var m = {};
    ops.forEach(function (x) {
      productsOf(x.op).forEach(function (p) {
        (m[p] = m[p] || []).push(x);
      });
    });
    return Object.keys(m)
      .sort(function (a, b) {
        return m[b].length - m[a].length || a.localeCompare(b);
      })
      .map(function (p) {
        return { p: p, ops: m[p] };
      });
  }
  var SHOW = 6;
  function more(id, n, key) {
    return n > SHOW
      ? '<button class="ctl more" data-more="' +
          key +
          '" style="justify-self:start">' +
          (st[key] ? "Fewer" : "More") +
          "</button>"
      : "";
  }
  function wireMore() {
    each("[data-more]", function (b) {
      b.onclick = function () {
        st[b.dataset.more] = !st[b.dataset.more];
        drawHead();
      };
    });
  }
  function drawProducts(ops) {
    var all = byProduct(ops),
      rows = st.allPP ? all : all.slice(0, SHOW);
    $("ppN").textContent = all.length
      ? plural(all.length, "product") +
        ", " +
        plural(ops.length, "opportunity", "opportunities") +
        "."
      : "";
    if (!rows.length) {
      $("ppGrid").innerHTML =
        '<p class="empty-h">No opportunities in this period.</p>';
      return;
    }
    $("ppGrid").innerHTML = rows
      .map(function (r) {
        var t = {};
        r.ops.forEach(function (x) {
          var ts = themesOf(x.op);
          if (!ts.length) ts = ["_none"];
          ts.forEach(function (k) {
            t[k] = (t[k] || 0) + 1;
          });
        });
        var tk = Object.keys(t).sort(function (a, b) {
          return (a === "_none") - (b === "_none") || t[b] - t[a];
        });
        var max = Math.max.apply(
          null,
          tk.map(function (k) {
            return t[k];
          }),
        );
        var seen = {},
          src = [];
        r.ops.forEach(function (x) {
          var it = x.item;
          if (!it.url || seen[it.url]) return;
          seen[it.url] = 1;
          src.push(it);
        });
        return (
          '<div class="pcard"><div class="pcard-h"><button class="pname" data-p="' +
          esc(r.p) +
          '">' +
          esc(r.p) +
          '</button><span class="pcount">' +
          esc(plural(r.ops.length, "opportunity", "opportunities")) +
          "</span></div>" +
          '<div class="tbars">' +
          tk
            .map(function (k) {
              return (
                '<button class="tbar" data-p="' +
                esc(r.p) +
                '" data-t="' +
                esc(k) +
                '" aria-label="' +
                esc(r.p + ", " + tname(k) + ": " + t[k]) +
                '"><span class="nm">' +
                esc(tname(k)) +
                '</span><span><span class="fill" style="width:' +
                (100 * t[k]) / max +
                '%"></span></span><span class="v">' +
                t[k] +
                "</span></button>"
              );
            })
            .join("") +
          "</div>" +
          '<div class="mini">From</div><div class="srcs">' +
          src
            .slice(0, 6)
            .map(function (it) {
              return (
                '<a href="' +
                esc(it.url) +
                '" target="_blank" rel="noopener" title="' +
                esc(it.title) +
                '">' +
                esc(it.title) +
                "</a>"
              );
            })
            .join("") +
          (src.length > 6
            ? '<button class="pname" style="font:12px var(--sans);color:var(--hero-muted)" data-p="' +
              esc(r.p) +
              '">and ' +
              (src.length - 6) +
              " more</button>"
            : "") +
          "</div></div>"
        );
      })
      .join("");
    $("ppMore").innerHTML = more("pp", all.length, "allPP");
    each("#ppGrid .pname", function (b) {
      b.onclick = function () {
        setFilter({ product: b.dataset.p });
      };
    });
    each("#ppGrid .tbar", function (b) {
      b.onclick = function () {
        setFilter({
          product: b.dataset.p,
          theme: b.dataset.t === "_none" ? "" : b.dataset.t,
        });
      };
    });
  }
  function drawNeeds(ops) {
    var all = byProduct(ops),
      rows = st.allNeed ? all : all.slice(0, SHOW);
    $("needMore").innerHTML = more("need", all.length, "allNeed");
    $("needN").textContent = all.length
      ? "Exists today, roadmap work, or a gap (new feature or unknown product status)"
      : "";
    if (!rows.length) {
      $("needGrid").innerHTML = "";
      return;
    }
    var col = {
      covered: "var(--s-cov)",
      roadmap: "var(--s-road)",
      gap: "var(--s-gap)",
    };
    $("needGrid").innerHTML = rows
      .map(function (r) {
        var c = { covered: 0, roadmap: 0, gap: 0 },
          caps = {},
          feat = 0;
        r.ops.forEach(function (x) {
          c[x.op.label] = (c[x.op.label] || 0) + 1;
          ((x.op.needs_building || {}).capabilities || []).forEach(
            function (id) {
              if (
                (CAPS[id] && CAPS[id].product === r.p) ||
                r.p === "No product cited"
              )
                caps[id] = (caps[id] || 0) + 1;
            },
          );
          if (x.op.new_feature) feat++;
        });
        var ck = Object.keys(caps)
          .sort(function (a, b) {
            return caps[b] - caps[a];
          })
          .slice(0, 4);
        return (
          '<div class="pcard"><div class="pcard-h"><button class="pname" data-p="' +
          esc(r.p) +
          '">' +
          esc(r.p) +
          '</button><span class="pcount">' +
          esc(plural(r.ops.length, "opportunity", "opportunities")) +
          "</span></div>" +
          '<div class="track" style="height:12px">' +
          ["covered", "roadmap", "gap"]
            .filter(function (k) {
              return c[k];
            })
            .map(function (k) {
              return (
                '<button class="seg" data-p="' +
                esc(r.p) +
                '" data-l="' +
                k +
                '" style="flex:' +
                c[k] +
                ";background:" +
                col[k] +
                '" aria-label="' +
                esc(r.p + ", " + LAB[k] + ": " + c[k]) +
                '" data-tip="' +
                esc(LAB[k] + ": " + c[k]) +
                '"></button>'
              );
            })
            .join("") +
          "</div>" +
          '<div class="need">' +
          ["covered", "roadmap", "gap"]
            .map(function (k) {
              return c[k]
                ? '<button data-p="' +
                    esc(r.p) +
                    '" data-l="' +
                    k +
                    '"><span><i class="sw" style="background:' +
                    col[k] +
                    '"></i> ' +
                    LAB[k] +
                    '</span><span class="v">' +
                    c[k] +
                    "</span></button>"
                : "";
            })
            .join("") +
          "</div>" +
          (ck.length || feat
            ? '<div class="mini">Work it depends on</div><div class="need">' +
              ck
                .map(function (id) {
                  return (
                    '<button data-cap="' +
                    esc(id) +
                    '" data-tip="' +
                    esc(
                      "Status: " +
                        CAPS[id].status.replace("_", " ") +
                        ". Source: " +
                        CAPS[id].source,
                    ) +
                    '"><span>' +
                    esc(CAPS[id].name) +
                    '</span><span class="v">' +
                    caps[id] +
                    "</span></button>"
                  );
                })
                .join("") +
              (feat
                ? '<button data-p="' +
                  esc(r.p) +
                  '" data-feat="1"><span>New features proposed</span><span class="v">' +
                  feat +
                  "</span></button>"
                : "") +
              "</div>"
            : "") +
          "</div>"
        );
      })
      .join("");
    each("#needGrid .pname", function (b) {
      b.onclick = function () {
        setFilter({ product: b.dataset.p });
      };
    });
    each("#needGrid [data-l]", function (b) {
      b.onclick = function () {
        setFilter({ product: b.dataset.p, label: b.dataset.l });
      };
    });
    each("#needGrid [data-feat]", function (b) {
      b.onclick = function () {
        setFilter({ product: b.dataset.p }, "features");
      };
    });
    each("#needGrid [data-cap]", function (b) {
      b.onclick = function () {
        st.view = "caps";
        st.hl = b.dataset.cap;
        render();
        var el = document.getElementById("cap-" + b.dataset.cap);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      };
    });
  }
  function drawStages(ops) {
    var stages = [
      ["suggested", "Suggested"],
      ["supports", "Team supports"],
      ["owner", "Owner set"],
      ["dev", "In development"],
    ];
    var tip = {
      suggested: "Every opportunity in this period.",
      supports: "More votes for than against.",
      owner: "Someone took ownership.",
      dev: "Owner set, next step is prototype, story or feature proposal, the team supports it, and no claim is flagged.",
    };
    $("stages").innerHTML =
      stages
        .map(function (s) {
          var n = ops.filter(function (x) {
            return reached(x.op, s[0]);
          }).length;
          return (
            '<button class="stat" data-s="' +
            s[0] +
            '" data-tip="' +
            esc(tip[s[0]]) +
            '"><b>' +
            n +
            "</b><span>" +
            s[1] +
            "</span></button>"
          );
        })
        .join("") + "";
    each("#stages .stat", function (b) {
      b.onclick = function () {
        var s = b.dataset.s;
        setFilter(
          s === "suggested" ? {} : { stage: s },
          s === "dev" ? "ready" : s === "supports" ? "supports" : "opps",
        );
      };
    });
  }
  function drawTrend() {
    var dates = DAYS.map(function (d) {
      return d.date;
    }).sort();
    $("trendSec").hidden = dates.length < TREND_MIN_DAYS;
    if (!THEMES.length) {
      $("trendSec").hidden = true;
      return;
    }
    if (dates.length < TREND_MIN_DAYS) return;
    var byDay = dates.map(function (dt) {
      var d = DAYS.filter(function (x) {
          return x.date === dt;
        })[0],
        c = {};
      d.items.forEach(function (it) {
        (it.opportunities || []).forEach(function (o) {
          themesOf(o).forEach(function (t) {
            c[t] = (c[t] || 0) + 1;
          });
        });
      });
      return c;
    });
    var max = 1;
    byDay.forEach(function (c) {
      Object.keys(c).forEach(function (k) {
        max = Math.max(max, c[k]);
      });
    });
    $("trend").innerHTML =
      '<p class="sub">Opportunities per run day, ' +
      esc(fmt(dates[0])) +
      " to " +
      esc(fmt(dates[dates.length - 1])) +
      '. Days without a run are gaps, not zeros.</p><div class="spark">' +
      THEMES.map(function (t) {
        return (
          "<span>" +
          esc(t.name) +
          '</span><span class="bars">' +
          byDay
            .map(function (c, i) {
              return (
                '<span title="' +
                esc(dates[i] + ": " + (c[t.id] || 0)) +
                '" style="height:' +
                (100 * (c[t.id] || 0)) / max +
                '%"></span>'
              );
            })
            .join("") +
          "</span>"
        );
      }).join("") +
      "</div>";
  }

  // ---- tabs, filters, chips, exports
  var TABS = [
    ["opps", "All opportunities"],
    ["features", "Feature proposals"],
  ];
  function drawTabs() {
    $("submitBtn").hidden = workspace.readonly;
    var ops = allOps(),
      nc = CONN.filter(function (c) {
        return c.status !== "connected" && c.status !== "configured";
      }).length;
    var cnt = {
      opps: ops.length,
      supports: ops.filter(function (x) {
        return tally(x.op.id).net > 0;
      }).length,
      ready: ops.filter(function (x) {
        return isDev(x.op);
      }).length,
      features: ops.filter(function (x) {
        return x.op.new_feature;
      }).length,
      sources: (anchor() || { sources: [] }).sources.length,
      eco: ecoEvents().length,
      caps: (CAT.capabilities || []).length,
      conn: nc,
    };
    $("tabs").innerHTML = TABS.map(function (t) {
      return t[0] === "|"
        ? '<span class="sep"></span>'
        : '<button role="tab" aria-selected="' +
            (st.view === t[0]) +
            '" data-view="' +
            t[0] +
            '">' +
            t[1] +
            ' <span class="c">' +
            cnt[t[0]] +
            "</span></button>";
    }).join("");
    each("#tabs button", function (b) {
      b.onclick = function () {
        st.view = b.dataset.view;
        render();
      };
    });
    var listView =
      ["opps", "supports", "ready", "features"].indexOf(st.view) >= 0;
    if (!listView) $("submitWrap").hidden = true;
    $("toolbar").hidden = !listView;
    $("active").hidden = !listView;
    var kinds = {};
    pItems().forEach(function (it) {
      srcKindsOf(it).forEach(function (k) {
        if (k) kinds[k] = 1;
      });
    });
    var prods = {};
    ops.forEach(function (x) {
      productsOf(x.op).forEach(function (p) {
        prods[p] = 1;
      });
    });
    function sel(id, label, opts, val) {
      return (
        "<div><h4>" +
        label +
        '</h4><select id="' +
        id +
        '"><option value="">Any</option>' +
        opts
          .map(function (o) {
            return (
              '<option value="' +
              esc(o[0]) +
              '"' +
              (val === o[0] ? " selected" : "") +
              ">" +
              esc(o[1]) +
              "</option>"
            );
          })
          .join("") +
        "</select></div>"
      );
    }
    $("filterBox").innerHTML =
      sel(
        "fLabel",
        "What it needs",
        [
          ["covered", "Exists today"],
          ["roadmap", "Roadmap"],
          ["gap", "Gap"],
        ],
        st.f.label,
      ) +
      sel(
        "fKind",
        "Kind",
        Object.keys(KIND).map(function (k) {
          return [k, KIND[k]];
        }),
        st.f.kind,
      ) +
      sel(
        "fProduct",
        "product",
        Object.keys(prods)
          .sort()
          .map(function (p) {
            return [p, p];
          }),
        st.f.product,
      ) +
      sel(
        "fTheme",
        "Problem theme",
        THEMES.map(function (t) {
          return [t.id, t.name];
        }),
        st.f.theme,
      ) +
      sel(
        "fSrc",
        "Source type",
        Object.keys(kinds)
          .sort()
          .map(function (k) {
            return [k, SRCKIND[k] || k];
          }),
        st.f.src,
      ) +
      '<label><input type="checkbox" id="fChecked"' +
      (st.f.checked ? " checked" : "") +
      "> Checked only</label>" +
      "";
    [
      ["fLabel", "label"],
      ["fKind", "kind"],
      ["fProduct", "product"],
      ["fTheme", "theme"],
      ["fSrc", "src"],
    ].forEach(function (p) {
      $(p[0]).onchange = function () {
        st.f[p[1]] = this.value;
        render();
      };
    });
    $("fChecked").onchange = function () {
      st.f.checked = this.checked;
      render();
    };
    var names = {
      label: function (v) {
        return LAB[v];
      },
      kind: function (v) {
        return KIND[v];
      },
      product: function (v) {
        return v;
      },
      theme: tname,
      src: function (v) {
        return SRCKIND[v] || v;
      },
      stage: function (v) {
        return {
          supports: "Team supports",
          owner: "Owner set",
          dev: "In development",
        }[v];
      },
      checked: function () {
        return "Checked only";
      },
      mine: function () {
        return "Mine";
      },
    };
    var on = Object.keys(st.f).filter(function (k) {
      return st.f[k];
    });
    $("filterSum").textContent = on.length
      ? "Filters · " + on.length
      : "Filters";
    $("active").innerHTML =
      on
        .map(function (k) {
          return (
            '<span class="chip">' +
            esc(names[k](st.f[k])) +
            '<button data-k="' +
            k +
            '" aria-label="Remove filter">×</button></span>'
          );
        })
        .join("") +
      (on.length > 1
        ? '<button class="btn" id="clearF" style="padding:3px 10px;font-size:12.5px">Clear all</button>'
        : "");
    each("#active .chip button", function (b) {
      b.onclick = function () {
        st.f[b.dataset.k] = typeof st.f[b.dataset.k] === "boolean" ? false : "";
        render();
      };
    });
    if ($("clearF"))
      $("clearF").onclick = function () {
        blank(st.f);
        render();
      };
    $("exportBox").innerHTML =
      '<h4>This period, with filters</h4><button class="btn" data-x="csv">Opportunities, spreadsheet (CSV)</button><button class="btn" data-x="json">Sources and opportunities, data (JSON)</button><h4>Workspace</h4><button class="btn" data-x="saved">Saved signals (JSON)</button><button class="btn" data-x="csvall">All opportunities, spreadsheet (CSV)</button>';
    each("#exportBox [data-x]", function (b) {
      b.onclick = function () {
        exportData(b.dataset.x);
      };
    });
  }
  $("q").addEventListener("input", function () {
    render();
  });
  function csvCell(v) {
    v = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v);
    if (/^\s*[=+\-@]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
  }
  function oppRow(o, it) {
    var nm = function (i) {
      return CAPS[i] ? CAPS[i].name : i;
    };
    return {
      date: dayOf(it).date,
      vote: team.votes.local[o.id] || 0,
      label: LAB[o.label],
      check: o.check === "confirmed" ? "checked" : "not checked",
      kind: KIND[o.kind] || o.kind,
      application: o.application,
      how: o.how,
      exists_today: o.exists_today.map(nm),
      needs_building: (o.needs_building.capabilities || []).map(nm),
      new_feature: o.new_feature,
      limitations: (o.gaps || []).map(function (g) {
        return g.gap;
      }),
      limits: o.limits || "",
      validation_test: o.validation_test || "",
      why_it_matters: o.why_it_matters,
      buyer_segment: o.buyer_segment,
      products: o.products || [],
      themes: (o.themes || []).map(function (t) {
        return t.name;
      }),
      next_step: o.next_step,
      source_title: it.title,
      source_url: it.url,
      published: (it.published || "").slice(0, 10),
    };
  }
  var download = workspace.download;
  function exportData(kind) {
    var rows,
      a = anchor();
    if (!a) return;
    if (kind === "saved") {
      download(
        "signals.json",
        JSON.stringify(workspace.signals, null, 2),
        "application/json",
      );
      return;
    }
    if (kind === "json") {
      download(
        "opportunity-map-" + st.period + "-" + a.date + ".json",
        JSON.stringify(
          {
            period: st.period,
            ending: a.date,
            items: pItems()
              .map(function (it) {
                var c = Object.assign({}, it);
                delete c._day;
                c.opportunities = (it.opportunities || []).filter(
                  function (op) {
                    return (
                      passes({ op: op, item: it }) &&
                      (st.view !== "features" || op.new_feature)
                    );
                  },
                );
                return c;
              })
              .filter(function (i) {
                return i.opportunities.length;
              }),
          },
          null,
          1,
        ),
        "application/json",
      );
      return;
    }
    if (kind === "csvall") {
      rows = [];
      var seen = {};
      DAYS.forEach(function (d) {
        d.items.forEach(function (it) {
          (it.opportunities || []).forEach(function (o) {
            if (seen[o.id]) return;
            seen[o.id] = 1;
            rows.push(oppRow(o, Object.assign({}, it, { _day: d })));
          });
        });
      });
    } else
      rows = allOps()
        .filter(passes)
        .filter(function (x) {
          return st.view !== "features" || x.op.new_feature;
        })
        .map(function (x) {
          return oppRow(x.op, x.item);
        });
    if (!rows.length) {
      alert("Nothing to export.");
      return;
    }
    var keys = Object.keys(rows[0]);
    download(
      "opportunities-" +
        (kind === "csvall" ? "all" : st.period + "-" + a.date) +
        ".csv",
      keys.join(",") +
        "\n" +
        rows
          .map(function (r) {
            return keys
              .map(function (k) {
                return csvCell(r[k]);
              })
              .join(",");
          })
          .join("\n"),
      "text/csv",
    );
  }

  // ---- opportunity card
  function capTag(id) {
    var c = CAPS[id],
      g = GAPS[id];
    if (g)
      return (
        '<button class="cap" data-cap="' +
        id +
        '" data-tip="' +
        esc("Known gap (" + g.product + "). Source: " + g.source) +
        '"><span class="dot"></span>' +
        esc(g.gap) +
        "</button>"
      );
    if (!c)
      return '<span class="cap" data-tip="Not in the capability list">An id not in the list</span>';
    return (
      '<button class="cap ' +
      c.status +
      '" data-cap="' +
      id +
      '" data-tip="' +
      esc(
        c.product +
          ". Status: " +
          c.status.replace("_", " ") +
          ". Source: " +
          c.source,
      ) +
      '"><span class="dot"></span>' +
      esc(c.name) +
      "</button>"
    );
  }
  function blk(h, inner) {
    if (
      DATA.manual &&
      [
        "Validation test",
        "What it would not do",
        "Assumptions still open",
        "Dependencies",
      ].indexOf(h) >= 0
    )
      return "";
    return inner
      ? '<div class="blk"><h4>' + h + "</h4>" + inner + "</div>"
      : "";
  }
  function lst(a) {
    return a && a.length
      ? "<ul>" +
          a
            .map(function (x) {
              return "<li>" + esc(x) + "</li>";
            })
            .join("") +
          "</ul>"
      : '<p class="note">None stated.</p>';
  }
  function evidenceBlock(o, it) {
    if (!o.new_feature) return "";
    var ev = o.revenue_evidence,
      status = dayOf(it).evidence_status || "";
    if (!ev) return "";
    function qs(a) {
      return a
        .map(function (q) {
          return (
            '<p class="quote">' +
            esc(q.quote) +
            '<br><span class="note">' +
            esc(q.meeting) +
            ", " +
            esc(q.date) +
            (q.origin ? " · " + esc(q.origin) : "") +
            " · " +
            esc(q.segment) +
            "</span></p>"
          );
        })
        .join("");
    }
    var buyer =
        ev.buyer ||
        (ev.quotes || []).filter(function (q) {
          return q.shows !== "competitor_move";
        }),
      comp =
        ev.competitor ||
        (ev.quotes || []).filter(function (q) {
          return q.shows === "competitor_move";
        });
    return (
      blk(
        "Buyer statements from meetings",
        buyer.length
          ? qs(buyer)
          : '<p class="note">' + esc(ev.if_none || "No source.") + "</p>",
      ) +
      (comp.length
        ? blk("Competitor moves from meetings, not buyer evidence", qs(comp))
        : "") +
      ((ev.dropped || []).length
        ? blk(
            "Quotes left out",
            '<p class="note">' +
              esc(plural(ev.dropped.length, "quote")) +
              " dropped because a name could not be removed without changing the meaning.</p>",
          )
        : "")
    );
  }
  function checksBlock(o) {
    var d = o.verification.details || [];
    var li = d
      .map(function (v) {
        var nm = CAPS[v.id] ? CAPS[v.id].name : v.id;
        return (
          "<li>" +
          (v.error
            ? esc(v.error)
            : v.id === "gap"
              ? (v.capability_ids.length
                  ? "Second model thinks a released capability may already apply. "
                  : "Second model agrees nothing released covers it. ") +
                esc(v.reason)
              : esc(nm) +
                (v.supports_claim
                  ? " can do what is claimed"
                  : " cannot do what is claimed") +
                (v.addresses
                  ? " and acts on the problem. "
                  : ", indirect fit. ") +
                esc(v.reason)) +
          "</li>"
        );
      })
      .join("");
    return blk(
      "Checks",
      (li
        ? "<ul>" + li + "</ul>"
        : '<p class="note">Second model did not run.</p>') +
        (o.unconfirmed_reasons.length
          ? '<ul class="why">' +
            o.unconfirmed_reasons
              .map(function (r) {
                return "<li>" + esc(r) + "</li>";
              })
              .join("") +
            "</ul>"
          : "") +
        (o.status_note ? '<p class="note">' + esc(o.status_note) + "</p>" : ""),
    );
  }
  function ckRow(ok, label, by) {
    return (
      '<li><span class="pf ' +
      (ok ? "y" : "n") +
      '">' +
      (ok ? "pass" : "fail") +
      "</span><span>" +
      esc(label) +
      '</span><span class="by">' +
      esc(by || "") +
      "</span></li>"
    );
  }
  function stepRows(id, day) {
    var r = ((day || {}).receipts || {})[id] || [];
    if (!r.length) return "";
    var g = [];
    r.forEach(function (x) {
      var k = x.step + "|" + x.model + "|" + x.prompt,
        l = g[g.length - 1];
      if (l && l.k === k) {
        l.n++;
        l.last = x;
      } else g.push({ k: k, n: 1, first: x, last: x });
    });
    return (
      '<div class="blk"><h4>Step log</h4><ul class="ck">' +
      g
        .map(function (e) {
          var x = e.first;
          return (
            '<li><span class="by">#' +
            esc(x.sequence) +
            "</span><span>" +
            esc(x.step) +
            " · " +
            esc(x.model) +
            (x.prompt
              ? " · " + esc(x.prompt.replace("mapper/prompts/", ""))
              : "") +
            (e.n > 1
              ? " · " + e.n + " records, to #" + esc(e.last.sequence)
              : "") +
            '</span><span class="hash">' +
            esc((e.last.record || "").slice(0, 19)) +
            "</span></li>"
          );
        })
        .join("") +
      "</ul></div>"
    );
  }
  function receipt(checks, inner, hash, date, watch) {
    var n = checks.filter(function (c) {
      return c[0];
    }).length;
    return (
      '<details class="rcpt"><summary>Receipts<span>' +
      n +
      " of " +
      checks.length +
      " checks passed</span>" +
      (hash
        ? '<span class="hash">source ' + esc(hash.slice(0, 19)) + "</span>"
        : "") +
      '</summary><div class="in">' +
      '<ul class="ck">' +
      checks
        .map(function (c) {
          return ckRow(c[0], c[1], c[2]);
        })
        .join("") +
      "</ul>" +
      inner +
      "" +
      "</div></details>"
    );
  }
  function receiptsOpp(o, it) {
    if (DATA.manual) return "";
    var sc = it.summary_check || {},
      scm = sc.model || {},
      d = (o.verification || {}).details || [],
      m = it.models || {},
      vm = (o.verification || {}).model || m.verify;
    var checks = [
      [
        !!(it.quote_check || {}).passed,
        "Summary quote is in the saved page",
        "code",
      ],
      [
        !((sc.code || {}).missing_terms || []).length,
        "Every figure and name in the summary is in the source",
        "code",
      ],
      [
        !!scm.supported,
        "Second model found every statement in the summary supported",
        scm.model || "",
      ],
      [
        (o.evidence || []).length > 0 &&
          o.evidence.every(function (e) {
            return e.found;
          }),
        "Every evidence quote is in the saved page",
        "code",
      ],
      [
        d.length > 0 &&
          d.every(function (v) {
            return v.supports_claim || v.id === "gap";
          }),
        "Checker kept each capability link",
        vm || "",
      ],
      [
        d.some(function (v) {
          return v.addresses || v.id === "gap";
        }),
        "At least one capability acts on the problem directly",
        vm || "",
      ],
      [
        !!(m.propose && vm && m.propose !== vm),
        "Checker is a different model from the proposer",
        (m.propose || "?") + " / " + (vm || "?"),
      ],
    ];
    return receipt(
      checks,
      checksBlock(o) + stepRows(it.id, dayOf(it)),
      it.source_text_hash,
      dayOf(it).date,
    );
  }
  // Issues created from this opportunity, and buttons for connected ticket systems.
  var TICKET_NAMES = {
    github: "GitHub",
    linear: "Linear",
    jira: "Jira",
    asana: "Asana",
    webhook: "Webhook",
  };
  function ticketBlock(o) {
    var made = o.tickets || [],
      todo = (workspace.ticketTargets || []).filter(function (t) {
        return !made.some(function (m) {
          return m.system === t.id;
        });
      });
    if (!made.length && !todo.length) return "";
    return (
      '<div class="ticket"><span>Issues</span>' +
      made
        .map(function (t) {
          var base = String(t.system).split(":")[0],
            name = TICKET_NAMES[base] || base;
          return t.url
            ? '<a href="' +
                esc(t.url) +
                '" target="_blank" rel="noopener">' +
                esc(name + " " + t.key) +
                " ↗</a>"
            : '<span class="sent">' + esc(name) + " · sent</span>";
        })
        .join("") +
      todo
        .map(function (t) {
          return (
            '<button class="btn" data-ticket="' +
            esc(o.id) +
            '" data-system="' +
            esc(t.id) +
            '">Create in ' +
            esc(t.name) +
            "</button>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  async function makeTicket(b) {
    b.disabled = true;
    b.textContent = "Creating…";
    var t = await workspace.createTicket(b.dataset.ticket, b.dataset.system);
    if (!t) {
      b.disabled = false;
      b.textContent = "Try again";
      return;
    }
    DAYS.forEach(function (d) {
      (d.items || []).forEach(function (it) {
        (it.opportunities || []).forEach(function (o) {
          if (o.id === b.dataset.ticket)
            o.tickets = (o.tickets || []).concat([t]);
        });
      });
    });
    var opened = Array.from(
      document.querySelectorAll(".card>details[open]"),
    ).map(function (d) {
      return d.parentElement.id;
    });
    _cache.key = "";
    render();
    opened.forEach(function (id) {
      if ($(id)) $(id).querySelector("details").open = true;
    });
  }
  function card(o, it) {
    var my = team.votes.local[o.id] || 0;
    var checked = o.check === "confirmed",
      fit = fitOf(o);
    var srcNames = it.sources
      .map(function (x) {
        return x.source;
      })
      .filter(function (v, i, a) {
        return a.indexOf(v) === i;
      });
    var by = (it.submitted_by || []).length
      ? " · submitted by " + it.submitted_by.join(", ")
      : it.submitted
        ? " · submitted by the team"
        : "";
    var need = o.needs_building.capabilities || [];
    return (
      '<div class="card" id="op-' +
      esc(o.id) +
      '"><details><summary>' +
      '<span class="ttl">' +
      esc(o.application) +
      "</span>" +
      '<span class="byline">' +
      productsOf(o)
        .map(function (p) {
          return (
            '<a href="#" class="plink" data-pf="' +
            esc(p) +
            '">' +
            esc(p) +
            "</a>"
          );
        })
        .join(", ") +
      " · from " +
      esc(srcNames.join(", ")) +
      esc(by) +
      " · " +
      esc(KIND[o.kind] || o.kind) +
      " · " +
      esc(o.buyer_segment) +
      "</span>" +
      '<span class="tags"><span class="tag ' +
      o.label +
      '" data-tip="' +
      esc(
        LABTIP[o.label] +
          (DATA.manual
            ? ""
            : checked
              ? " Checked: quotes are in the source and a second model agreed."
              : " Not checked: " + o.unconfirmed_reasons.join("; ")) +
          (fit === "indirect"
            ? " Indirect fit: the capabilities relate to the problem only indirectly."
            : ""),
      ) +
      '">' +
      LAB[o.label] +
      (DATA.manual || checked ? "" : " · not checked") +
      (fit === "indirect" ? " · indirect" : "") +
      "</span></span>" +
      '</summary><div class="body">' +
      '<div class="vote"><span>Vote</span>' +
      [1, -1]
        .map(function (v) {
          return (
            '<button class="btn" aria-pressed="' +
            (v === my) +
            '" data-act="' +
            (v === 1 ? "up" : "down") +
            '" data-op="' +
            esc(o.id) +
            '">' +
            (v === 1 ? "Support" : "Pass") +
            "</button>"
          );
        })
        .join("") +
      "</div>" +
      ticketBlock(o) +
      '<div class="how">' +
      esc(o.how) +
      "</div>" +
      '<div class="grid2">' +
      blk(
        "Exists today",
        o.exists_today.length
          ? '<div class="tags">' +
              o.exists_today.map(capTag).join("") +
              "</div>"
          : '<p class="note">Nothing released.</p>',
      ) +
      blk(
        "Needs building",
        (need.length
          ? '<div class="tags">' + need.map(capTag).join("") + "</div>"
          : "") +
          (o.new_feature
            ? '<p style="margin-top:6px"><b>New feature:</b> ' +
              esc(o.new_feature) +
              "</p>"
            : "") +
          (!need.length && !o.new_feature
            ? '<p class="note">Nothing.</p>'
            : ""),
      ) +
      ((o.gaps || []).length
        ? blk(
            "Known limitations",
            '<div class="tags">' +
              o.gaps
                .map(function (g) {
                  return capTag(g.id);
                })
                .join("") +
              "</div>",
          )
        : "") +
      blk(
        "What it would not do",
        "<p>" + esc(o.limits || "Not stated.") + "</p>",
      ) +
      blk(
        "Validation test",
        "<p>" + esc(o.validation_test || "Not stated.") + "</p>",
      ) +
      blk("Why it matters", "<p>" + esc(o.why_it_matters) + "</p>") +
      blk(
        "Evidence from the source",
        o.evidence.length
          ? o.evidence
              .map(function (e) {
                return (
                  '<p class="quote"><a href="' +
                  esc(frag(it.url, e.quote)) +
                  '" target="_blank" rel="noopener">' +
                  esc(e.quote) +
                  "</a>" +
                  (e.found
                    ? ""
                    : ' <span class="tag bad">not in source</span>') +
                  "</p>"
                );
              })
              .join("")
          : "<p>No source.</p>",
      ) +
      blk("Assumptions still open", lst(o.assumptions)) +
      blk("Dependencies", lst(o.dependencies)) +
      evidenceBlock(o, it) +
      "</div>" +
      receiptsOpp(o, it) +
      "</div></details>" +
      "</div></div>"
    );
  }
  function srcHead(it) {
    var kinds = srcKindsOf(it).filter(Boolean),
      prim = it.sources.some(function (s) {
        return srcMeta(it, s.source).publisher === "primary";
      });
    var date = it.published ? it.published.slice(0, 10) : "";
    var dateTxt = DATA.manual
      ? "Matched " + date
      : date
        ? (it.date_origin === "page" ? "published " + date : date) +
          (it.listed ? " · listed " + it.listed.slice(0, 10) : "")
        : "no publication date on the page";
    var seen = {},
      links = it.sources
        .filter(function (s) {
          if (seen[s.source + s.url]) return false;
          seen[s.source + s.url] = 1;
          return true;
        })
        .map(function (s) {
          return (
            '<a href="' +
            esc(s.url) +
            '" target="_blank" rel="noopener">' +
            esc(s.source) +
            "</a>"
          );
        })
        .join(", ");
    return (
      '<div class="src-head"><div class="src-title"><a href="' +
      esc(it.url) +
      '" target="_blank" rel="noopener">' +
      esc(it.title) +
      "</a></div>" +
      '<div class="src-meta">' +
      links +
      (kinds.length
        ? ' <span class="tag">' + esc(SRCKIND[kinds[0]] || kinds[0]) + "</span>"
        : "") +
      (prim
        ? ' <span class="tag" data-tip="The party it happened to, or that did the work">primary source</span>'
        : "") +
      (it.severity && it.severity.level
        ? ' <span class="tag" data-tip="' +
          esc(
            it.severity.origin === "source"
              ? "From the source: " + it.severity.evidence
              : "Set by the model; the source printed no score",
          ) +
          '">' +
          esc(it.severity.level) +
          (it.severity.origin === "model" ? " (model)" : "") +
          "</span>"
        : "") +
      (it.submitted ? ' <span class="tag hyp">added by the team</span>' : "") +
      " <span" +
      (it.listed
        ? ' data-tip="The page\'s own publication date. The feed listed it later."'
        : "") +
      ">" +
      esc(dateTxt) +
      "</span></div>" +
      (it.summary ? '<div class="src-sum">' + esc(it.summary) + "</div>" : "") +
      "</div>"
    );
  }

  // ---- views
  function viewOpps(extra, emptyMsg) {
    var blocks = [],
      oos = [];
    pItems().forEach(function (it) {
      if (!(it.opportunities || []).length) {
        oos.push(it);
        return;
      }
      var ops = it.opportunities
        .map(function (o) {
          return { op: o, item: it };
        })
        .filter(passes)
        .filter(function (x) {
          return extra ? extra(x) : true;
        });
      if (ops.length) blocks.push({ it: it, ops: ops });
    });
    blocks.sort(function (a, b) {
      var na = Math.max.apply(
          null,
          a.ops.map(function (x) {
            return tally(x.op.id).net;
          }),
        ),
        nb = Math.max.apply(
          null,
          b.ops.map(function (x) {
            return tally(x.op.id).net;
          }),
        );
      return (
        nb - na ||
        b.ops.some(function (x) {
          return x.op.check === "confirmed";
        }) -
          a.ops.some(function (x) {
            return x.op.check === "confirmed";
          }) ||
        (SEV[b.it.severity.level] || 0) - (SEV[a.it.severity.level] || 0)
      );
    });
    var n = blocks.reduce(function (s, b) {
      return s + b.ops.length;
    }, 0);
    var html =
      '<p class="note" style="margin:0">' +
      esc(
        plural(n, "opportunity", "opportunities") +
          " from " +
          plural(blocks.length, "source"),
      ) +
      ".</p>";
    html += blocks.length
      ? blocks
          .map(function (b) {
            return (
              '<article class="src">' +
              srcHead(b.it) +
              b.ops
                .map(function (x) {
                  return card(x.op, b.it);
                })
                .join("") +
              "</article>"
            );
          })
          .join("")
      : '<div class="empty">' +
        (emptyMsg || "Nothing matches these filters.") +
        "</div>";
    if (oos.length && !extra)
      html +=
        '<details class="oos"><summary>' +
        esc(plural(oos.length, "source")) +
        " read with no product link</summary><ul>" +
        oos
          .map(function (it) {
            return (
              '<li><a href="' +
              esc(it.url) +
              '" target="_blank" rel="noopener">' +
              esc(it.title) +
              '</a> <span class="note">' +
              esc(
                it.sources
                  .map(function (s) {
                    return s.source;
                  })
                  .join(", "),
              ) +
              (it.status_note ? " · " + esc(it.status_note) : "") +
              "</span></li>"
            );
          })
          .join("") +
        "</ul></details>";
    return '<div class="list">' + html + "</div>";
  }
  function viewFeatures() {
    if (DATA.manual)
      return viewOpps(function (x) {
        return !!x.op.new_feature;
      }, "No feature proposals match.");

    var rows = allOps()
      .filter(passes)
      .filter(function (x) {
        return x.op.new_feature;
      });
    var st0 = (anchor() || {}).evidence_status;
    var head =
      st0 === "not_connected"
        ? '<div class="empty" style="text-align:left">Buyer evidence: not connected in the cloud. No meeting transcripts were available for this snapshot.</div>'
        : "";
    if (!rows.length)
      return (
        '<div class="list">' +
        head +
        '<div class="empty">No feature proposals match.</div></div>'
      );
    var withBuyer = rows.filter(function (x) {
      var e = x.op.revenue_evidence;
      return e && (e.buyer || []).length;
    }).length;
    return (
      '<div class="list">' +
      head +
      '<p class="note" style="margin:0">' +
      esc(plural(rows.length, "feature proposal")) +
      ", " +
      esc(withBuyer) +
      ' with a buyer statement from a meeting.</p><div class="tw"><table class="t"><thead><tr><th>New feature</th><th>From</th><th>Buyer statements</th><th>Competitor moves</th></tr></thead><tbody>' +
      rows
        .map(function (x) {
          var o = x.op,
            ev = o.revenue_evidence,
            t = tally(o.id);
          var q = function (a) {
            return a
              .map(function (q) {
                return (
                  '<div class="quote">' +
                  esc(q.quote) +
                  '<div class="note">' +
                  esc(q.meeting) +
                  ", " +
                  esc(q.date) +
                  (q.origin ? " · " + esc(q.origin) : "") +
                  "</div></div>"
                );
              })
              .join("");
          };
          var buyer = ev ? ev.buyer || [] : [],
            comp = ev ? ev.competitor || [] : [];
          var none = ev
            ? esc(ev.if_none || "No source.")
            : dayOf(x.item).evidence_status === "not_connected"
              ? "Not connected in the cloud."
              : "Not searched yet.";
          return (
            "<tr><td><strong>" +
            esc(o.new_feature) +
            '</strong><div class="note">' +
            esc(o.buyer_segment) +
            '</div></td><td><a href="#op-' +
            esc(o.id) +
            '" data-goto="' +
            esc(o.id) +
            '">' +
            esc(x.item.title) +
            "</a></td><td>" +
            (buyer.length
              ? q(buyer)
              : '<span class="note">' + none + "</span>") +
            "</td><td>" +
            (comp.length ? q(comp) : '<span class="note">None</span>') +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div></div>"
    );
  }
  function viewSources() {
    var a = anchor() || { sources: [], items: [], submissions: {} },
      sub = a.submissions || {};
    var rows = a.sources
      .map(function (s) {
        var n = a.items.filter(function (i) {
          return i.sources.some(function (x) {
            return x.source === s.name;
          });
        }).length;
        var status = s.status || (s.ok ? "ok" : "failed"),
          h = s.health || {};
        var flags = [];
        if (h.undated) flags.push(h.undated + " undated skipped");
        if (h.future_dated)
          flags.push(h.future_dated + " future-dated skipped");
        if (h.capped) flags.push(h.capped + " over the source limit");
        if (h.stale)
          flags.push("stale: newest entry " + (h.newest || "").slice(0, 10));
        return (
          '<details data-fstat="' +
          esc(STATUS[status] || status) +
          '" data-fkind="' +
          esc(SRCKIND[s.kind] || s.kind || "") +
          '"><summary><span><b>' +
          esc(s.name) +
          '</b> <span class="note">' +
          esc(SRCKIND[s.kind] || s.kind || "") +
          '</span></span><span class="st ' +
          status +
          '">' +
          esc(STATUS[status] || status) +
          '</span><span class="n mono">' +
          esc(plural(n, "item")) +
          '</span></summary><div class="in">' +
          "<div>" +
          esc(s.reason) +
          "</div>" +
          (flags.length
            ? "<div>Health: " + esc(flags.join(" · ")) + "</div>"
            : "") +
          '<div>Address: <span class="mono" style="overflow-wrap:anywhere">' +
          esc(s.address || "none yet") +
          "</span></div><div>" +
          esc(
            (s.publisher === "primary"
              ? "Primary source"
              : "Reports on others") +
              (s.topics && s.topics.length ? " · " + s.topics.join(", ") : ""),
          ) +
          "</div></div></details>"
        );
      })
      .join("");
    var subs = (sub.accepted || [])
      .map(function (s) {
        return (
          "<tr><td>" +
          esc(s.kind) +
          '</td><td style="overflow-wrap:anywhere">' +
          esc(s.value) +
          "</td><td>" +
          esc(s.note) +
          "</td><td>" +
          esc(s.by) +
          "</td></tr>"
        );
      })
      .join("");
    var rej = (sub.rejected || [])
      .map(function (s) {
        return "<li>" + esc(s.value || s.file) + ": " + esc(s.reason) + "</li>";
      })
      .join("");
    var stats = uniq(
        a.sources.map(function (s) {
          var x = s.status || (s.ok ? "ok" : "failed");
          return STATUS[x] || x;
        }),
      ),
      kinds = uniq(
        a.sources
          .map(function (s) {
            return SRCKIND[s.kind] || s.kind || "";
          })
          .filter(Boolean),
      );
    return (
      '<div class="list"><p class="note" style="margin:0">' +
      esc(a.date ? fmt(a.date) : "") +
      "</p>" +
      filterBar("srcs", [
        ["fstat", "All statuses", stats],
        ["fkind", "All kinds", kinds],
      ]) +
      '<div class="acc" id="f-srcs">' +
      rows +
      "</div>" +
      '<h3 class="sec">Submitted sources</h3>' +
      (subs
        ? '<div class="tw"><table class="t"><thead><tr><th>Type</th><th>Value</th><th>Why</th><th>From</th></tr></thead><tbody>' +
          subs +
          "</tbody></table></div>"
        : '<p class="note">Nothing added for this run.</p>') +
      (rej
        ? '<h3 class="sec">Not used</h3><ul class="note">' + rej + "</ul>"
        : "") +
      '<h3 class="sec">Saved signals</h3><div id="waiting" class="note"></div></div>'
    );
  }
  function receiptsEvent(e) {
    if (DATA.manual) return "";
    var v = e.verify || {},
      why = e.why_unchecked || [];
    var has = function (x) {
      return why.some(function (w) {
        return w.indexOf(x) >= 0;
      });
    };
    var checks = [
      [!has("summary quote"), "Quote is in the saved page", "code"],
      [
        !has("actor") && !has("no actor"),
        "The page names " + (e.actor || "the actor"),
        "code",
      ],
      [
        !has("summary names terms"),
        "Every figure and name in the summary is on the page",
        "code",
      ],
      [
        !has("does not exist"),
        "Every capability id exists in the list",
        "code",
      ],
      [
        !!v.supported,
        "Second model found the summary supported",
        v.model || "",
      ],
      [
        !!v.quote_found,
        "Second model's own quote is on the page",
        v.model || "",
      ],
      [
        !!(v.model && !v.same_model),
        "Checker is a different model from the reader",
        (e.model || "?") + " / " + (v.model || "?"),
      ],
    ];
    var inner =
      (why.length
        ? '<div class="blk"><h4>Why it is not checked</h4><ul class="why">' +
          why
            .map(function (w) {
              return "<li>" + esc(w) + "</li>";
            })
            .join("") +
          "</ul></div>"
        : "") +
      (v.quote
        ? '<div class="blk"><h4>Second model quoted</h4><p class="quote">' +
          esc(v.quote) +
          "</p></div>"
        : "") +
      stepRows(e.id, { receipts: ECO.receipts || {} });
    return receipt(checks, inner, e.source_text_hash, ECO.date, "ecosystem");
  }
  function viewEco() {
    if (!ECO)
      return '<div class="empty">The AI news has not been read yet. </div>';
    var ev = ecoEvents(),
      f = st.ef || {};
    var match = function (e) {
      return (
        (!f.kind || k3(e) === f.kind) &&
        (!f.type || e.event_type === f.type) &&
        (!f.product ||
          held(e).some(function (o) {
            return o.product === f.product;
          }))
      );
    };
    var hits = ev.filter(function (e) {
        return k3(e) && match(e);
      }),
      rest = ev.filter(function (e) {
        return !k3(e) && match(e);
      });
    var cnt = function (k) {
      return ev.filter(function (e) {
        return k3(e) === k;
      }).length;
    };
    var chips = [
      ["", "Everything", ev.length],
      ["first", K3NAME.first, cnt("first")],
      ["need", K3NAME.need, cnt("need")],
      ["both", K3NAME.both, cnt("both")],
    ];
    var srcs = (ECO.sources || []).filter(function (x) {
        return x.type !== "search";
      }),
      fail = srcs.filter(function (x) {
        return x.status === "failed";
      }).length;
    var active =
      (f.product
        ? '<span class="chip">' +
          esc(f.product) +
          '<button data-ecl aria-label="Clear">×</button></span>'
        : "") +
      (f.type
        ? '<span class="chip">' +
          esc(ETYPE[f.type] || f.type) +
          '<button data-ecl aria-label="Clear">×</button></span>'
        : "");
    var seenN = (ECO.already_seen || []).length,
      les = ECO.lessons && ECO.lessons !== "None yet." ? ECO.lessons : "";
    return (
      '<div class="list"><p class="note" style="margin:0">Last 48 hours to ' +
      esc(fmt(ECO.date)) +
      " · " +
      plural(srcs.length, "feed") +
      (fail ? ", " + fail + " failed" : "") +
      (seenN
        ? " · " +
          plural(seenN, "item") +
          " skipped, already covered on an earlier day"
        : "") +
      "</p>" +
      '<div class="chips2"><div class="seg2">' +
      chips
        .map(function (x) {
          return (
            '<button data-ek="' +
            x[0] +
            '" aria-pressed="' +
            ((f.kind || "") === x[0]) +
            '">' +
            esc(x[1]) +
            ' <span class="mono">' +
            x[2] +
            "</span></button>"
          );
        })
        .join("") +
      "</div>" +
      active +
      "</div>" +
      (hits.length
        ? '<div class="tiles">' + hits.map(tileEvent).join("") + "</div>"
        : '<div class="empty">Nothing here touches our products.</div>') +
      (rest.length
        ? '<details class="oos"><summary>' +
          plural(rest.length, "other item") +
          ' with no product link or that did not pass the checks</summary><div class="tw" style="margin-top:8px"><table class="t"><tbody>' +
          rest
            .map(function (e) {
              return (
                '<tr data-ev="' +
                esc(e.id) +
                '" style="cursor:pointer"><td><b>' +
                esc(e.title) +
                '</b><div class="note">' +
                esc(e.actor || "") +
                " · " +
                esc(ETYPE[e.event_type] || "") +
                '</div></td><td class="note">' +
                (e.check === "checked"
                  ? "No product link"
                  : "Did not pass: " + esc((e.why_unchecked || [])[0] || "")) +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div></details>"
        : "") +
      '<details class="oos"><summary>What the agent learned from earlier runs</summary>' +
      (les
        ? '<pre style="white-space:pre-wrap;font:12.5px/1.5 var(--mono);margin:8px 0 0">' +
          esc(les) +
          "</pre>"
        : '<p class="note">Nothing yet.</p>') +
      "</details>" +
      (seenN
        ? '<details class="oos"><summary>' +
          plural(seenN, "item") +
          " already covered on an earlier day</summary><ul>" +
          ECO.already_seen
            .map(function (x) {
              return (
                '<li><a href="' +
                esc(x.url) +
                '" target="_blank" rel="noopener">' +
                esc(x.title) +
                '</a> <span class="note">first seen ' +
                esc(x.first_seen) +
                ", " +
                esc(x.why) +
                "</span></li>"
              );
            })
            .join("") +
          "</ul></details>"
        : "") +
      '<details class="oos"><summary>Feeds read (' +
      srcs.length +
      ')</summary><div class="tw" style="margin-top:8px"><table class="t"><tbody>' +
      srcs
        .map(function (x) {
          return (
            "<tr><td><b>" +
            esc(x.name) +
            '</b></td><td><span class="st ' +
            esc(x.status) +
            '">' +
            esc(STATUS[x.status] || x.status) +
            '</span></td><td class="note">' +
            esc(x.reason) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div></details></div>"
    );
  }
  function ghCell(c, u) {
    if (u)
      return (
        '<a href="' +
        esc(u.url) +
        '" target="_blank" rel="noopener">' +
        esc(u.repo) +
        "</a><div>" +
        esc(u.file) +
        "</div>"
      );
    var rs = (CAT.repos || []).filter(function (r) {
      return r.products.indexOf(c.product) >= 0;
    });
    return rs.length
      ? rs
          .map(function (r) {
            return (
              '<a href="https://github.com/' +
              esc(r.repo) +
              '" target="_blank" rel="noopener">' +
              esc(r.repo) +
              "</a>"
            );
          })
          .join("<br>")
      : "No repository linked";
  }
  function viewCaps() {
    var cc = {};
    allOps().forEach(function (x) {
      x.op.capability_ids.concat(x.op.gap_ids).forEach(function (i) {
        cc[i] = (cc[i] || 0) + 1;
      });
    });
    var snap = CAT.snapshot || {};
    var caps = (CAT.capabilities || []).slice().sort(function (a, b) {
      return (
        (cc[b.id] || 0) - (cc[a.id] || 0) || a.product.localeCompare(b.product)
      );
    });
    var ch = prodChanges(),
      chBy = {};
    ch.forEach(function (u) {
      chBy[u.capability_id] = u;
    });
    var drift = PROD
      ? '<div class="drift"><b>Product repositories, ' +
        esc(fmt(PROD.date)) +
        "</b><span>" +
        (ch.length
          ? plural(ch.length, "capability", "capabilities") +
            " shipped but listed as unreleased."
          : "Matches this list.") +
        "</span>" +
        ch
          .map(function (u) {
            var c = CAPS[u.capability_id] || {};
            return (
              "<span><b>" +
              esc(c.name || u.capability_id) +
              "</b>: " +
              esc(u.current_status.replace("_", " ")) +
              " to " +
              esc(u.status.replace("_", " ")) +
              '. <a href="' +
              esc(u.url) +
              '" target="_blank" rel="noopener">' +
              esc(u.repo) +
              ", " +
              esc(u.file) +
              '</a>: <span class="quote" style="display:inline;border:0;padding:0">"' +
              esc(u.quote) +
              '"</span></span>'
            );
          })
          .join("") +
        "</div>"
      : "";
    return (
      '<div class="list">' +
      filterBar("caps", [
        [
          "fprod",
          "All products",
          uniq(
            caps.map(function (c) {
              return c.product;
            }),
          ),
        ],
        [
          "fstat",
          "All statuses",
          uniq(
            caps.map(function (c) {
              return c.status.replace("_", " ");
            }),
          ),
        ],
      ]) +
      drift +
      '<div class="tw"><table class="t" id="f-caps"><thead><tr><th>Capability</th><th>Product</th><th>Status</th><th>GitHub</th><th>Opportunities</th></tr></thead><tbody>' +
      caps
        .map(function (c) {
          return (
            '<tr id="cap-' +
            c.id +
            '" data-fprod="' +
            esc(c.product) +
            '" data-fstat="' +
            esc(c.status.replace("_", " ")) +
            '" class="' +
            (st.hl === c.id ? "hl" : "") +
            '"><td><strong>' +
            esc(c.name) +
            '</strong><div class="note">' +
            esc(c.does) +
            "</div></td><td>" +
            esc(c.product) +
            '</td><td><span class="tag ' +
            (c.status === "released"
              ? "covered"
              : c.status === "unknown"
                ? "gap"
                : "roadmap") +
            '" data-tip="' +
            esc(c.source) +
            '">' +
            c.status.replace("_", " ") +
            "</span>" +
            (chBy[c.id]
              ? '<div class="note">GitHub: ' +
                esc(chBy[c.id].status.replace("_", " ")) +
                "</div>"
              : "") +
            '</td><td class="note">' +
            ghCell(c, chBy[c.id]) +
            '</td><td class="mono">' +
            (cc[c.id] || "") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>" +
      '<h3 class="sec">Known gaps</h3><div class="tw"><table class="t"><thead><tr><th>Gap</th><th>Product</th><th>Source</th><th>Opportunities</th></tr></thead><tbody>' +
      (CAT.gaps || [])
        .map(function (g) {
          return (
            '<tr id="cap-' +
            g.id +
            '" class="' +
            (st.hl === g.id ? "hl" : "") +
            '"><td>' +
            esc(g.gap) +
            "</td><td>" +
            esc(g.product) +
            '</td><td class="note">' +
            esc(g.source) +
            '</td><td class="mono">' +
            (cc[g.id] || "") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div></div>"
    );
  }
  function viewConn() {
    return (
      '<div class="list"><div class="conn">' +
      CONN.map(function (c) {
        return (
          '<div class="row"><span class="cstat ' +
          esc(c.status.replace(" ", "-")) +
          '">' +
          esc(c.status) +
          "</span><span><b>" +
          esc(c.name) +
          '</b><span class="d">' +
          esc(c.detail) +
          "</span></span></div>"
        );
      }).join("") +
      "</div></div>"
    );
  }

  function render() {
    var pg = pageOf(st.view);
    if (location.hash.slice(1) !== HASH[pg])
      history.replaceState(null, "", "#" + HASH[pg]);
    $("dash").hidden = pg !== "home";
    document.querySelector("main").hidden = pg === "home";
    drawNav();
    drawHead();
    drawTabs();
    $("tabs").hidden = pg !== "opps";
    if (pg === "home") {
      wire();
      return;
    }
    var v = st.view,
      html;
    if (v === "opps") html = viewOpps(null);
    else if (v === "supports")
      html = viewOpps(function (x) {
        return tally(x.op.id).net > 0;
      }, "No supported opportunities yet.");
    else if (v === "ready")
      html = viewOpps(function (x) {
        return isDev(x.op);
      }, "Nothing is ready yet. Ready means someone owns it, the next step is prototype, story or feature proposal, the team supports it, and no claim is flagged.");
    else if (v === "features") html = viewFeatures();
    else if (v === "sources") html = viewSources();
    else if (v === "conn") html = viewConn();
    else if (v === "eco") html = viewEco();
    else html = viewCaps();
    var heads = {
      opps: ["Opportunities"],
      eco: ["AI news"],
      caps: ["Capabilities"],
      sources: ["Sources"],
      conn: ["Connections in the snapshot"],
    };
    var hd = heads[pg] || [""];
    $("phead").innerHTML =
      pageHead(hd[0], "") +
      (pg === "opps" ? oppCharts() : pg === "caps" ? capChart() : "");
    wireCharts();
    $("view").innerHTML = html;
    wire();
    if (v === "caps" && st.hl) {
      var el = document.getElementById("cap-" + st.hl);
      if (el) el.scrollIntoView({ block: "center" });
    }
  }

  function wireCaps(root) {
    Array.prototype.forEach.call(
      root.querySelectorAll("[data-cap]"),
      function (b) {
        b.onclick = function (e) {
          e.preventDefault();
          closeDrawer();
          st.hl = b.dataset.cap;
          st.view = "caps";
          render();
        };
      },
    );
  }
  $("drX").onclick = closeDrawer;
  $("scrim").onclick = closeDrawer;
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeDrawer();
  });
  function wireCharts() {
    each("[data-op-prod]", function (b) {
      b.onclick = function () {
        setFilter({ product: b.dataset.opProd });
      };
    });
    each("[data-op-theme]", function (b) {
      b.onclick = function () {
        setFilter({ theme: b.dataset.opTheme });
      };
    });
  }
  function wire() {
    each('a[href=""],a[href^="#:~:"]', function (a) {
      a.replaceWith(document.createTextNode(a.textContent));
    });

    each("[data-ek]", function (b) {
      b.onclick = function () {
        st.ef = { kind: b.dataset.ek };
        render();
      };
    });
    each("[data-ecl]", function (b) {
      b.onclick = function () {
        st.ef = {};
        render();
      };
    });
    each("[data-ev]", function (b) {
      b.onclick = function () {
        var e = evById(b.dataset.ev);
        if (e) openDrawer(drawerEvent(e));
      };
    });
    each("[data-drift]", function (b) {
      b.onclick = function () {
        openDrawer(drawerDrift(b.dataset.drift));
      };
    });
    each("[data-rise]", function (b) {
      b.onclick = function () {
        openDrawer(drawerPriority(b.dataset.rise));
      };
    });
    each("[data-cap]", function (b) {
      b.onclick = function (e) {
        e.preventDefault();
        e.stopPropagation();
        st.hl = b.dataset.cap;
        st.view = "caps";
        render();
      };
    });
    each("[data-goto]", function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        st.view = "opps";
        blank(st.f);
        $("q").value = "";
        render();
        var el = document.getElementById("op-" + a.dataset.goto);
        if (el) {
          el.querySelector("details").open = true;
          el.scrollIntoView({ block: "center" });
        }
      };
    });
    if (workspace.readonly)
      each(".vote", function (v) {
        v.hidden = true;
      });
    each("[data-ticket]", function (b) {
      b.onclick = function () {
        makeTicket(b);
      };
    });
    each('[data-act="up"],[data-act="down"]', function (b) {
      b.onclick = function () {
        vote(b.dataset.op, b.dataset.act === "up" ? 1 : -1);
      };
    });
    each(".plink", function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        e.stopPropagation();
        setFilter({ product: a.dataset.pf });
      };
    });
    drawWaiting();
  }
  $("submitBtn").onclick = function () {
    var w = $("submitWrap");
    w.hidden = !w.hidden;
    if (!w.hidden) {
      w.innerHTML =
        '<form class="add" id="addForm"><select id="addKind" aria-label="Type"><option value="link">Article link</option><option value="feed">Feed</option><option value="keyword">Keyword</option><option value="topic">Topic</option></select><select id="addWatch" aria-label="For"><option value="ecosystem">Ecosystem news</option><option value="incidents">Security incident</option></select><input id="addValue" placeholder="https://, a keyword or a topic" aria-label="Address or keyword" required><input id="addNote" placeholder="Why it matters (optional)" aria-label="Why"><button class="btn primary" id="addBtn">Add</button><span class="note" id="addMsg" role="status" style="grid-column:1/-1">' +
        (workspace.demo
          ? "Sample only. Signals disappear when you exit."
          : "Public HTTPS links and feeds are read on the next scan. Search terms need Brave Search.") +
        "</span></form>";
      $("addForm").onsubmit = addSource;
      $("addValue").focus();
    }
  };
  function note(t) {
    var m = $("addMsg");
    if (m) m.textContent = t;
  }
  function drawWaiting() {
    var w = $("waiting");
    if (!w) return;
    w.innerHTML = workspace.signals.length
      ? workspace.signals
          .map(function (s, i) {
            return (
              '<div class="signal"><div><b>' +
              esc(s.value) +
              "</b><p>" +
              esc(s.kind) +
              " · " +
              esc(s.watch) +
              " · " +
              esc(s.note) +
              '</p></div><button class="btn" data-remove="' +
              i +
              '">Remove</button></div>'
            );
          })
          .join("")
      : "No saved signals.";
    each("[data-remove]", function (b) {
      b.hidden = workspace.readonly;
      b.onclick = async function () {
        if (await workspace.removeSignal(+b.dataset.remove)) drawWaiting();
      };
    });
  }
  async function addSource(e) {
    e.preventDefault();
    var k = $("addKind").value,
      v = $("addValue").value.trim();
    if (
      !v ||
      ((k === "link" || k === "feed") &&
        !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(v))
    ) {
      note(
        "Enter a keyword, topic or valid web address for the selected type.",
      );
      return;
    }
    if (
      !(await workspace.saveSignal({
        kind: k,
        value: v,
        note: $("addNote").value.trim(),
        watch: $("addWatch").value,
        created: new Date().toISOString(),
      }))
    ) {
      note("Could not save this signal.");
      return;
    }
    $("addValue").value = "";
    $("addNote").value = "";
    note(
      workspace.demo
        ? "Saved in this demo until you exit."
        : "Saved to the workspace. Review it under Sources.",
    );
  }
  async function vote(id, value) {
    var votes = team.votes.local,
      next = votes[id] === value ? 0 : value;
    if (workspace.readonly || !(await workspace.vote(id, next))) return;
    var opened = Array.from(
      document.querySelectorAll(".card>details[open]"),
    ).map(function (d) {
      return d.parentElement.id;
    });
    render();
    opened.forEach(function (id) {
      if ($(id)) $(id).querySelector("details").open = true;
    });
  }
  // Ask the map: answers come from the server, cite accepted matches, and never run in demos.
  function drawAnswer(r) {
    var num = {};
    r.sources.forEach(function (m, i) {
      num[m.id] = i + 1;
    });
    var cite = function (ids) {
      return ids
        .filter(function (id) {
          return num[id];
        })
        .map(function (id) {
          return (
            '<a href="#ask-src-' +
            num[id] +
            '" class="cite">[' +
            num[id] +
            "]</a>"
          );
        })
        .join("");
    };
    return (
      (r.answer ? '<p class="ask-a">' + esc(r.answer) + "</p>" : "") +
      (r.points.length
        ? '<ul class="ask-p">' +
          r.points
            .map(function (p) {
              return "<li>" + esc(p.text) + " " + cite(p.match_ids) + "</li>";
            })
            .join("") +
          "</ul>"
        : "") +
      (r.note ? '<p class="ask-meta">' + esc(r.note) + "</p>" : "") +
      '<p class="ask-meta">' +
      (r.provider ? "Answered by " + esc(r.provider) + " from " : "Showing ") +
      r.considered +
      " of " +
      r.accepted +
      " accepted matches, chosen by " +
      (r.mode === "meaning" ? "meaning" : "matching words") +
      (r.provider ? ". Check the sources before acting." : ".") +
      "</p>" +
      (r.sources.length
        ? "<h4>" +
          (r.points.length ? "Sources" : "Most relevant matches") +
          '</h4><ol class="ask-s">' +
          r.sources
            .map(function (m, i) {
              return (
                '<li id="ask-src-' +
                (i + 1) +
                '"><b>' +
                (m.url
                  ? '<a href="' +
                    esc(m.url) +
                    '" target="_blank" rel="noopener">' +
                    esc(m.application) +
                    "</a>"
                  : esc(m.application)) +
                "</b><span>" +
                esc(m.product + " / " + m.capability) +
                " · " +
                esc(fmt(m.date)) +
                " · " +
                esc(m.source || "") +
                "</span>" +
                (m.quote ? "<q>" + esc(m.quote) + "</q>" : "") +
                "</li>"
              );
            })
            .join("") +
          "</ol>"
        : "")
    );
  }
  if ($("ask") && workspace.ask) {
    $("ask").hidden = false;
    $("ask").onsubmit = async function (e) {
      e.preventDefault();
      var q = $("askQ").value.trim();
      if (q.length < 3) return;
      $("askBtn").disabled = true;
      $("askOut").innerHTML = '<p class="ask-meta">Reading the evidence…</p>';
      var r = await workspace.ask(q);
      $("askBtn").disabled = false;
      $("askOut").innerHTML = r.error
        ? '<p class="ask-meta">' + esc(r.error) + "</p>"
        : drawAnswer(r);
    };
  }
  DAYS.forEach(function (d, i) {
    var o = document.createElement("option");
    o.value = i;
    o.textContent = d.date;
    $("day").appendChild(o);
  });
  $("day").onchange = function () {
    st.day = +this.value;
    _cache.key = "";
    render();
  };
  st.view = fromHash();
  window.addEventListener("hashchange", function () {
    st.view = fromHash();
    render();
  });
  render();
};
