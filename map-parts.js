// Rendering helpers that hold no map state: text cleanup, charts, sparklines, tiles,
// receipts and the Ask the map answer. Loaded after map-labels.js and before map.js.
window.MapParts = (function (L) {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  var KIND3 = L.KIND3,
    K3NAME = L.K3NAME,
    K3TIP = L.K3TIP,
    STATP = L.STATP,
    OPPILL = L.OPPILL,
    ERANK = L.ERANK,
    OPPVIEWS = L.OPPVIEWS;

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
  function pageOf(v) {
    return OPPVIEWS.indexOf(v) >= 0 ? "opps" : v;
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
  function dayNum(d) {
    return Math.floor(
      Date.parse(String(d).slice(0, 10) + "T00:00:00Z") / 864e5,
    );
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
  function closeDrawer() {
    $("drawer").hidden = true;
    $("scrim").hidden = true;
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
  function csvCell(v) {
    v = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v);
    if (/^\s*[=+\-@]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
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
  function note(t) {
    var m = $("addMsg");
    if (m) m.textContent = t;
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

  return {
    $: $,
    uniq: uniq,
    filterBar: filterBar,
    applyFilter: applyFilter,
    clean: clean,
    esc: esc,
    frag: frag,
    fmt: fmt,
    plural: plural,
    each: each,
    blank: blank,
    applyTheme: applyTheme,
    fitOf: fitOf,
    productsOf: productsOf,
    themesOf: themesOf,
    hbars: hbars,
    pageOf: pageOf,
    pageHead: pageHead,
    held: held,
    lead: lead,
    k3: k3,
    headline: headline,
    pill: pill,
    tileEvent: tileEvent,
    tileOpp: tileOpp,
    tileRising: tileRising,
    hitsByProduct: hitsByProduct,
    dayNum: dayNum,
    byMomentum: byMomentum,
    spark: spark,
    delta: delta,
    velocityLabel: velocityLabel,
    countUp: countUp,
    evRow: evRow,
    closeDrawer: closeDrawer,
    byProduct: byProduct,
    csvCell: csvCell,
    lst: lst,
    ckRow: ckRow,
    stepRows: stepRows,
    receipt: receipt,
    note: note,
    drawAnswer: drawAnswer,
  };
})(window.MapLabels);
