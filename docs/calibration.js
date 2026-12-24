"use strict";
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
/* 勝率校準（每幣／分數區間）：只讀後台封存紙上帳本結算快照
   calibration-snapshot.json。任一層樣本 <30 不顯示勝率百分比，
   只顯示 n/30 與勝敗筆數——1 勝 0 敗不是 100% 勝率。
   層級：該幣×區間 -> 該幣 -> 區間；整體只作背景。
   校準不加分、不放寬門檻、不改價位。
   分數定義（問題3）：區間綁後台 score_version 的封存分數（門檻±35/±55），
   網站即時分數（±55/65/70）定義不同，禁止塞入後台區間（會系統性高估區間）；
   網站訊號只查該幣層+整體背景，後台快照訊號（snapshot=true）才查區間層。 */
(function () {
  var BUCKETS = [[35, 50], [50, 65], [65, 80], [80, Infinity]];
  var snap = null, loadFailed = false;
  function bucketLabel(score) {
    var m = Math.abs(Number(score) || 0);
    for (var k = 0; k < BUCKETS.length; k++) {
      if (m >= BUCKETS[k][0] && m < BUCKETS[k][1])
        return BUCKETS[k][1] === Infinity ? "|score| >=" + BUCKETS[k][0]
          : "|score| " + BUCKETS[k][0] + "-" + BUCKETS[k][1];
    }
    return null;
  }
  function pct(x) { return (x * 100).toFixed(1) + "%"; }
  function fmtGroup(g) {
    if (!g) return "n=0/30";
    if (g.sufficient && g.n>=30 && g.win_rate != null && g.win_rate>=0 && g.win_rate<=1) {
      var ci = g.win_ci95 ? "（95% 區間 " + pct(g.win_ci95[0]) + "–" + pct(g.win_ci95[1]) + "）" : "";
      return "校準勝率 " + pct(g.win_rate) + ci + "，n=" + g.n +
        "（" + g.wins + " 勝 " + g.losses + " 敗，平均淨 " +
        (g.avg_net_r >= 0 ? "+" : "") + Number(g.avg_net_r).toFixed(3) + "R）";
    }
    return "資料不足 n=" + g.n + "/" + (g.min_sample || 30) +
      "（" + g.wins + " 勝 " + g.losses + " 敗，不給勝率%）";
  }
  function lookup(sym, score, isBackendScore) {
    if (!snap) return null;
    var label = isBackendScore ? bucketLabel(score) : null; /* 網站分數不入後台區間 */
    var symG = sym && snap.symbols ? snap.symbols[String(sym).toUpperCase()] : null;
    var bothG = symG && label && symG.buckets ? symG.buckets[label] : null;
    var bucketG = label && snap.buckets ? snap.buckets[label] : null;
    var levels = [["該幣×區間", bothG], ["該幣", symG], ["分數區間", bucketG]];
    for (var k = 0; k < levels.length; k++) {
      if (levels[k][1] && levels[k][1].sufficient && levels[k][1].n>=30)
        return { source: levels[k][0], group: levels[k][1], label: label,
                 symG: symG, bucketG: bucketG, bothG: bothG };
    }
    return { source: null, group: null, label: label,
             symG: symG, bucketG: bucketG, bothG: bothG };
  }
  /* 幣卡 meta 用的一行短標 */
  function short(i) {
    if (!i || i.code) return "未校準（台股無結算帳本）";
    if (!snap) return loadFailed ? "未校準（校準快照載入失敗，不補假）" : "校準載入中";
    var r = lookup(i.sym, i.score, i.snapshot === true);
    if (r && r.source) return r.source + " " + fmtGroup(r.group);
    var sn = r && r.symG ? r.symG.n : 0;
    var bn = r && r.bucketG ? r.bucketG.n : 0;
    return "未校準（該幣 n=" + sn + "/30 · 區間 n=" + bn + "/30）";
  }
  /* 思考引擎／複製文字用的完整一句 */
  function forItem(i) {
    if (!i || i.code) return "台股尚無封存紙上結算帳本，勝率未校準，不宣稱勝率。";
    if (!snap) return loadFailed
      ? "校準快照載入失敗，勝率未校準，不補假、不宣稱勝率。"
      : "校準快照載入中，本步不補假、不宣稱勝率。";
    var r = lookup(i.sym, i.score, i.snapshot === true);
    var head = "紙上結算校準（整體 n=" + snap.overall.n + "，" +
      snap.overall.wins + " 勝 " + snap.overall.losses + " 敗，累計淨 " +
      (snap.overall.cum_net_r >= 0 ? "+" : "") +
      Number(snap.overall.cum_net_r).toFixed(3) + "R）：";
    if (r.source) return head + "以「" + r.source + "」層級，" + fmtGroup(r.group) +
      "。勝率含成本（淨 R>0 才算勝），仍非獲利保證。";
    return head + i.sym + " " + fmtGroup(r.symG) + "；" +
      (r.label ? r.label + " " + fmtGroup(r.bucketG) : "分數區間層不套用（網站即時分數與後台封存分數定義不同，只查該幣層）") +
      "。任一層未滿 30 筆不給勝率%，分數不是勝率。";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function renderPanel() {
    var sum = document.getElementById("calibSummary");
    var body = document.getElementById("calibBody");
    if (!sum || !body) return;
    if (!snap) {
      sum.textContent = loadFailed ? "快照載入失敗，未校準" : "載入中…";
      if (loadFailed) body.innerHTML = '<p class="pool-info">校準快照載入失敗：勝率未校準，不補假數字。</p>';
      return;
    }
    var o = snap.overall;
    sum.textContent = o.sufficient
      ? "整體 " + fmtGroup(o)
      : o.n === 0 ? "尚無驗證（n=0），不給勝率%"
      : "整體資料不足 n=" + o.n + "/30（" + o.wins + " 勝 " + o.losses + " 敗），尚無任何層級可給勝率%";
    var rows = Object.keys(snap.buckets || {}).map(function (label) {
      return "<div>" + esc(label) + "：" + esc(fmtGroup(snap.buckets[label])) + "</div>";
    }).join("");
    var syms = Object.keys(snap.symbols || {}).sort();
    var symRows = syms.length ? syms.map(function (sym) {
      var g = snap.symbols[sym];
      var dirs = g.by_direction ? Object.keys(g.by_direction).map(function (d) {
        return (d === "long" ? "做多" : "做空") + " n=" + g.by_direction[d].n;
      }).join(" · ") : "";
      return "<div><b>" + esc(sym) + "</b>：" + esc(fmtGroup(g)) +
        (dirs ? "（" + esc(dirs) + "）" : "") + "</div>";
    }).join("") : "<div>尚無已結算紙上訊號。</div>";
    var when = snap.generated_at_ms
      ? new Date(snap.generated_at_ms).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })
      : "—";
    body.innerHTML =
      '<p class="pool-info">來源：紙上封存＋影子前向追蹤＋凍結回測多來源（非真單），評分版本 ' +
      esc(snap.score_version || "—") + "，快照 " + esc(when) + "（UTC+8）。" +
      "勝＝淨 R&gt;0（含成本）；任一層滿 30 筆才顯示校準勝率（Laplace 平滑＋95% 區間＋平均淨 R），" +
      "未滿只顯示 n/30。分數區間為後台封存分數定義（±35/±55門檻），網站即時分數（±55/65/70）不塞入此區間。校準只供參考，不加分、不放寬門檻、不保證獲利。</p>" +
      (snap.sources ? '<div class="pool-info"><b>多來源校準</b>' +
        Object.keys(snap.sources).map(function (k) {
          var g = snap.sources[k];
          return "<div>" + esc(g.label || k) + "：" + esc(fmtGroup(g)) +
            (g.open != null ? "（追蹤中 " + g.open + " 筆）" : "") + "</div>";
        }).join("") +
        (snap.combined ? "<div><b>綜合估計</b>：" +
          (snap.combined.win_rate_estimate != null
            ? "勝率約 " + pct(snap.combined.win_rate_estimate) +
              "，平均淨 " + Number(snap.combined.avg_net_r_estimate).toFixed(3) +
              "R（加權 n=" + snap.combined.weighted_n + "）"
            : "樣本不足") + "；" + esc(snap.combined.note || "") + "</div>" : "") +
        "</div>" : "") +
      '<div class="pool-info"><b>分數區間</b>' + rows + "</div>" +
      '<div class="pool-info" style="margin-top:8px"><b>每幣</b>' + symRows + "</div>";
  }
  function load() {
    fetch("calibration-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { snap = j; renderPanel(); })
      .catch(function () { loadFailed = true; renderPanel(); });
  }
  window.DHCalib = { short: short, forItem: forItem, lookup: lookup,
                     bucketLabel: bucketLabel, _fmtGroup: fmtGroup,
                     _setSnap: function (j) { snap = j; } };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", function () { renderPanel(); idle(load); });
  else { renderPanel(); idle(load); }
})();
