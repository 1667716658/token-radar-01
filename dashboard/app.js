(function () {
  "use strict";
  var data = window.BOARD_DATA || { rows: [] };
  var rows = Array.isArray(data.rows) ? data.rows.slice() : [];
  var selectedSlug = rows.length ? rows[0].slug : null;
  var sortKey = "rank";
  var sortDir = 1;

  function el(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function money(v) {
    if (typeof v !== "number" || !isFinite(v)) return "-";
    if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + Math.round(v);
  }
  function pct(v) {
    if (typeof v !== "number" || !isFinite(v)) return "-";
    return (v > 0 ? "+" : "") + v.toFixed(1) + "%";
  }

  el("meta").innerHTML =
    "<b>Snapshot as of " + esc(data.as_of || "unknown") + "</b>" +
    esc(data.source || "Sealed snapshot") + "<br>Static board, no network calls";
  el("method").textContent = data.methodology ||
    "Run main.ts against the sealed snapshot to generate this board.";

  var watchCount = rows.filter(function (r) { return r.watchlist; }).length;
  var totalTvl = rows.reduce(function (a, r) { return a + (r.tvl_usd || 0); }, 0);
  var cats = {};
  rows.forEach(function (r) { cats[r.category] = true; });
  el("stats").innerHTML = [
    [rows.length, "Protocols ranked"],
    [watchCount, "Watchlist covered"],
    [money(totalTvl), "Combined TVL"],
    [Object.keys(cats).length, "Categories"]
  ].map(function (s) {
    return '<div class="stat"><div class="v">' + esc(s[0]) + '</div><div class="k">' + esc(s[1]) + "</div></div>";
  }).join("");

  function fillSelect(id, values) {
    var sel = el(id);
    values.sort().forEach(function (v) {
      var o = document.createElement("option");
      o.value = v; o.textContent = v; sel.appendChild(o);
    });
  }
  var chainSet = {};
  rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainSet[c] = true; }); });
  fillSelect("category", Object.keys(cats));
  fillSelect("chain", Object.keys(chainSet));

  function filtered() {
    var q = el("q").value.trim().toLowerCase();
    var cat = el("category").value;
    var chain = el("chain").value;
    var minTvl = Number(el("minTvl").value) || 0;
    var watchOnly = el("watchOnly").checked;
    var out = rows.filter(function (r) {
      if (cat && r.category !== cat) return false;
      if (chain && (r.chains || []).indexOf(chain) < 0) return false;
      if ((r.tvl_usd || 0) < minTvl) return false;
      if (watchOnly && !r.watchlist) return false;
      if (q) {
        var hay = [r.name, r.slug, r.category, (r.chains || []).join(" ")]
          .join(" ").toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    out.sort(function (a, b) {
      var x = a[sortKey], y = b[sortKey];
      if (typeof x === "string") return sortDir * x.localeCompare(String(y));
      x = typeof x === "number" ? x : -Infinity;
      y = typeof y === "number" ? y : -Infinity;
      return sortDir * (x - y) || a.rank - b.rank;
    });
    return out;
  }

  function renderDetail(r) {
    if (!r) {
      el("detail").innerHTML = '<p class="empty">Select a protocol to see its detail and farm steps.</p>';
      return;
    }
    var steps = (r.farm_steps || []).map(function (s) {
      return "<li>" + esc(s) + "</li>";
    }).join("");
    el("detail").innerHTML =
      "<h2>#" + esc(r.rank) + " " + esc(r.name) +
        (r.watchlist ? '<span class="badge">watchlist</span>' : "") + "</h2>" +
      '<p class="token">Snapshot ' + esc(r.token_record || "records no token") + "</p>" +
      '<dl class="kv">' +
        "<div><dt>Implied value</dt><dd>" + money(r.implied_value_usd) + "</dd></div>" +
        "<div><dt>TVL</dt><dd>" + money(r.tvl_usd) + "</dd></div>" +
        "<div><dt>7d change</dt><dd>" + pct(r.change_7d) + "</dd></div>" +
        "<div><dt>Listed</dt><dd>" + esc(r.listed_at || "-") + "</dd></div>" +
        "<div><dt>Category</dt><dd>" + esc(r.category) + "</dd></div>" +
        "<div><dt>Chains</dt><dd>" + esc((r.chains || []).join(", ") || "-") + "</dd></div>" +
      "</dl>" +
      '<h3>Why it ranks here</h3><p class="why">' + esc(r.rationale || "") + "</p>" +
      "<h3>Farm steps</h3><ol>" + steps + "</ol>";
  }

  function render() {
    var list = filtered();
    el("count").textContent = "Showing " + list.length + " of " + rows.length + " protocols";
    el("empty").hidden = list.length > 0;
    el("rows").innerHTML = list.map(function (r) {
      var cls = typeof r.change_7d === "number" ? (r.change_7d >= 0 ? "pos" : "neg") : "";
      return '<tr data-slug="' + esc(r.slug) + '"' +
        (r.slug === selectedSlug ? ' class="selected"' : "") + ">" +
        '<td class="rank">' + esc(r.rank) + "</td>" +
        '<td><span class="name">' + esc(r.name) + "</span>" +
          (r.watchlist ? '<span class="badge">watchlist</span>' : "") +
          '<div class="slug">' + esc(r.slug) + "</div></td>" +
        "<td>" + esc(r.category) + "</td>" +
        '<td class="chains">' + esc((r.chains || []).join(", ")) + "</td>" +
        '<td class="num">' + money(r.tvl_usd) + "</td>" +
        '<td class="num ' + cls + '">' + pct(r.change_7d) + "</td>" +
        '<td class="num">' + money(r.implied_value_usd) + "</td></tr>";
    }).join("");
    var trs = el("rows").querySelectorAll("tr[data-slug]");
    Array.prototype.forEach.call(trs, function (tr) {
      tr.addEventListener("click", function () {
        selectedSlug = tr.getAttribute("data-slug");
        render();
      });
    });
    document.querySelectorAll("th button[data-sort]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-sort") === sortKey);
    });
    var current = rows.filter(function (r) { return r.slug === selectedSlug; })[0];
    renderDetail(current || list[0] || null);
  }

  ["q", "category", "chain", "minTvl", "watchOnly"].forEach(function (id) {
    el(id).addEventListener("input", render);
    el(id).addEventListener("change", render);
  });
  el("sort").addEventListener("change", function () {
    sortKey = el("sort").value;
    sortDir = sortKey === "rank" || sortKey === "name" ? 1 : -1;
    render();
  });
  document.querySelectorAll("th button[data-sort]").forEach(function (b) {
    b.addEventListener("click", function () {
      var key = b.getAttribute("data-sort");
      if (sortKey === key) sortDir = -sortDir;
      else { sortKey = key; sortDir = key === "rank" || key === "name" ? 1 : -1; }
      el("sort").value = key;
      render();
    });
  });
  el("reset").addEventListener("click", function () {
    el("q").value = ""; el("category").value = ""; el("chain").value = "";
    el("minTvl").value = "0"; el("watchOnly").checked = false;
    sortKey = "rank"; sortDir = 1; el("sort").value = "rank";
    render();
  });

  render();
})();
