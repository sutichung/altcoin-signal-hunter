"use strict";
/* 勝率校準（每幣／分數區間）：只讀後台封存紙上帳本結算快照
   calibration-snapshot.json。任一層樣本 <30 不顯示勝率百分比，
   只顯示 n/30 與勝敗筆數——1 勝 0 敗不是 100% 勝率。
   層級：該幣×區間 -> 該幣 -> 區間；整體只作背景。
   校準不加分、不放寬門檻、不改價位。
   分數定義（問題3）：區間綁後台 score_version 的封存分數（門檻±35/±55），
   網站即時分數（±55/65/70）定義不同，禁止塞入後台區間（會系統性高估區間）；
   網站訊號只查該幣層+整體背景，後台快照訊號（snapshot=true）才查區間層。 */
(function () {
  /* idle 移入模組內，避免全域同名互蓋。 */
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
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
  function pct(x) { if (typeof x !== "number" || !Number.isFinite(x)) return "缺失"; var v = x * 100;
    /* 99.96%不顯示100.0%、0.04%不顯示0.0%:邊界改2位 */
    return ((v > 99.95 && v < 100) || (v > 0 && v < 0.05) ? v.toFixed(2) : v.toFixed(1)) + "%"; }
  function fmtR(v) { if (typeof v !== "number" || !Number.isFinite(v)) return "缺失"; var t = v.toFixed(3);
    return (Number(t) === 0 ? "0.000" : (v >= 0 ? "+" : "") + t) + "R"; }
  function groupOk(g) {
    return g && Number.isInteger(g.n) && g.n>=0
      && Number.isInteger(g.wins) && g.wins>=0
      && Number.isInteger(g.losses) && g.losses>=0
      && g.wins+g.losses<=g.n;
  }
  function fmtGroup(g) {
    if (!groupOk(g)) return "校準資料異常，不給勝率%";
    if (g.sufficient && g.n>=30 && typeof g.win_rate==="number"
        && Number.isFinite(g.win_rate) && g.win_rate>=0 && g.win_rate<=1
        && Math.abs(g.win_rate - (g.wins + 1) / (g.n + 2)) <= 0.001
        && typeof g.avg_net_r==="number" && Number.isFinite(g.avg_net_r) && Math.abs(g.avg_net_r)<=10) {
      var ciOk = Array.isArray(g.win_ci95)&&g.win_ci95.length>=2
        &&g.win_ci95.slice(0,2).every(function(v){return typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=1;})
        &&g.win_ci95[0]<=g.win_ci95[1]
        &&g.win_ci95[0]<=g.wins/g.n+0.001&&g.win_ci95[1]>=g.wins/g.n-0.001;
      var ci = ciOk ? "（95% 區間 " + pct(g.win_ci95[0]) + "–" + pct(g.win_ci95[1]) + "）" : "";
      return "校準勝率 " + pct(g.win_rate) + ci + "，n=" + g.n +
        "（" + g.wins + " 勝 " + g.losses + " 敗，平均淨 " +
        fmtR(g.avg_net_r) + "）";
    }
    return "資料不足 n=" + g.n + "/" + (Number.isInteger(g.min_sample)&&g.min_sample>=30?g.min_sample:30) +
      "（" + g.wins + " 勝 " + g.losses + " 敗，不給勝率%）";
  }
  function lookup(sym, score, isBackendScore) {
    if (!snap) return null;
    if (snap.generated_at_ms !== undefined
        && (typeof snap.generated_at_ms !== "number"
          || !Number.isFinite(snap.generated_at_ms)
          || snap.generated_at_ms <= 0
          || snap.generated_at_ms > Date.now() + 60000
          || Date.now() - snap.generated_at_ms > 7 * 86400e3)) return null;
    var label = isBackendScore ? bucketLabel(score) : null; /* 網站分數不入後台區間 */
    var symG = sym && snap.symbols ? snap.symbols[String(sym).toUpperCase()] : null;
    var bothG = symG && label && symG.buckets ? symG.buckets[label] : null;
    var bucketG = label && snap.buckets ? snap.buckets[label] : null;
    var levels = [["該幣×區間", bothG], ["該幣", symG], ["分數區間", bucketG]];
    for (var k = 0; k < levels.length; k++) {
      if (groupOk(levels[k][1]) && levels[k][1].sufficient && levels[k][1].n>=30
          && typeof levels[k][1].win_rate==="number"&&Number.isFinite(levels[k][1].win_rate))
        return { source: levels[k][0], group: levels[k][1], label: label,
                 symG: symG, bucketG: bucketG, bothG: bothG };
    }
    return { source: null, group: null, label: label,
             symG: symG, bucketG: bucketG, bothG: bothG };
  }
  /* 幣卡 meta 用的一行短標 */
  function snapAgeText() {
    var t = snap && snap.generated_at_ms;
    if (typeof t !== "number" || !Number.isFinite(t) || t <= 0 || t > Date.now() + 60000)
      return "快照時間異常";
    var ms = Math.max(0, Date.now() - t), h = Math.floor(ms / 3600e3);
    if (h < 1) { var m = Math.floor(ms / 60000); return m < 1 ? "快照剛剛" : "快照 " + m + " 分鐘前"; }
    return h < 24 ? "快照 " + h + " 小時前" : "快照 " + Math.floor(h / 24) + " 天前";
  }
  function short(i) {
    if (!i || i.code) return "未校準（台股無結算帳本）";
    if (!snap) return loadFailed ? "未校準（校準快照載入失敗，不補假）" : "校準載入中";
    if (loadFailed) return "未校準（本輪更新失敗，顯示上一份" + snapAgeText() + "，不補假）";
    var r = lookup(i.sym, i.score, i.snapshot === true);
    if (!r) return "未校準（校準快照過期/異常，不補假）";
    if (r.source) return r.source + " " + fmtGroup(r.group);
    var sn = r && groupOk(r.symG) ? r.symG.n : 0;
    if (!r.label) return "未校準（該幣 n=" + sn + "/30 · 網站分數不套後台區間）";
    var bn = r && groupOk(r.bucketG) ? r.bucketG.n : 0;
    return "未校準（該幣 n=" + sn + "/30 · 區間 n=" + bn + "/30）";
  }
  /* 思考引擎／複製文字用的完整一句 */
  function forItem(i) {
    if (!i || i.code) return "台股尚無封存紙上結算帳本，勝率未校準，不宣稱勝率。";
    if (!snap) return loadFailed
      ? "校準快照載入失敗，勝率未校準，不補假、不宣稱勝率。"
      : "校準快照載入中，本步不補假、不宣稱勝率。";
    if (loadFailed) return "校準快照本輪更新失敗，顯示上一份（" + snapAgeText()
      + "）只作背景，勝率未校準、不宣稱勝率。";
    var r = lookup(i.sym, i.score, i.snapshot === true);
    if (!r) return "校準快照過期/異常，勝率未校準，不補假、不宣稱勝率。";
    if (!groupOk(snap.overall)
        || typeof snap.overall.cum_net_r!=="number"
        || !Number.isFinite(snap.overall.cum_net_r))
      return "校準快照整體欄位異常，勝率未校準，不宣稱勝率。";
    var head = "紙上結算校準（整體 n=" + snap.overall.n + "，" +
      snap.overall.wins + " 勝 " + snap.overall.losses + " 敗，累計淨 " +
      fmtR(snap.overall.cum_net_r) + "）：";
    if (r.source) return head + "以「" + r.source + "」層級，" + fmtGroup(r.group) +
      "。勝率含成本（淨 R>0 才算勝），仍非獲利保證。";
    return head + i.sym + " " + fmtGroup(r.symG) + "；" +
      (r.label ? r.label + " " + fmtGroup(r.bucketG) : "分數區間層不套用（網站即時分數與後台封存分數定義不同，只查該幣層）") +
      "。任一層未滿 30 筆不給勝率%，分數不是勝率。";
  }
  /* combined 前向揭露：欄位齊全且自洽才結構化顯示，舊快照不造假 */
  function forwardText(c) {
    if (!c) return "";
    var ints = [c.forward_n, c.paper_n, c.shadow_forward_n, c.backtest_n];
    if (!ints.every(function (v) { return Number.isInteger(v) && v >= 0; })) return "";
    if (c.paper_n + c.shadow_forward_n !== c.forward_n) return "";
    if (Number.isInteger(c.actual_n) && c.forward_n + c.backtest_n !== c.actual_n) return "";
    var share = typeof c.backtest_share === "number" && Number.isFinite(c.backtest_share)
      && c.backtest_share >= 0 && c.backtest_share <= 1 ? "（回測占 " + pct(c.backtest_share) + "）" : "";
    return "前向 n=" + c.forward_n + "（紙上 " + c.paper_n + "＋影子 " + c.shadow_forward_n
      + "）、回測 n=" + c.backtest_n + share
      + (c.forward_n < 30 ? "，前向 n<30 估計主要來自回測、非前向驗證" : "") + "；";
  }
  function esc(s) {
    return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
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
    if (!groupOk(o)) {
      sum.textContent = "校準快照整體欄位異常，未校準";
      body.innerHTML = '<p class="pool-info">校準快照欄位異常：勝率未校準，不補假數字。</p>';
      return;
    }
    sum.textContent = (loadFailed ? "⚠本輪更新失敗（顯示上一份快照）· " : "")
      + snapAgeText() + " · " + (o.sufficient
      ? "整體 " + fmtGroup(o)
      : o.n === 0 ? "尚無驗證（n=0），不給勝率%"
      : "整體資料不足 n=" + o.n + "/30（" + o.wins + " 勝 " + o.losses + " 敗），尚無任何層級可給勝率%");
    var rows = Object.keys(snap.buckets || {}).map(function (label) {
      return "<div>" + esc(label) + "：" + esc(fmtGroup(snap.buckets[label])) + "</div>";
    }).join("");
    var syms = Object.keys(snap.symbols || {}).sort();
    var symRows = syms.length ? syms.map(function (sym) {
      var g = snap.symbols[sym];
      var dirs = (g && g.by_direction && typeof g.by_direction === "object")
        ? Object.keys(g.by_direction).map(function (d) {
            var dn = g.by_direction[d] && g.by_direction[d].n;
            return (d === "long" ? "做多" : d === "short" ? "做空" : d)
              + " n=" + (Number.isInteger(dn) && dn >= 0 ? dn : "缺失");
          }).join(" · ") : "";
      return "<div><b>" + esc(sym) + "</b>：" + esc(fmtGroup(g)) +
        (dirs ? "（" + esc(dirs) + "）" : "") + "</div>";
    }).join("") : "<div>尚無已結算紙上訊號。</div>";
    var genOk = typeof snap.generated_at_ms==="number"
      && Number.isFinite(snap.generated_at_ms)&&snap.generated_at_ms>0
      && snap.generated_at_ms<=Date.now()+60000
      && Date.now()-snap.generated_at_ms<=7*86400e3;
    var when = genOk
      ? new Date(snap.generated_at_ms).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, hourCycle: "h23" })
      : "時間異常/過舊";
    var bannerShown = body.innerHTML && body.innerHTML.indexOf("本輪更新失敗") >= 0;
    body.innerHTML =
      (loadFailed ? '<p class="pool-info"' + (bannerShown ? "" : ' role="status"') + '>⚠ 本輪更新失敗（抓取失敗或格式異常）：'
        + '以下是上一份快照（' + esc(snapAgeText()) + '），只作背景；背景自動重試。</p>' : "")
      + '<p class="pool-info count">來源：紙上封存＋影子前向追蹤＋凍結回測多來源（非真單），評分版本 ' +
      esc(snap.score_version || "—") + "，快照 " + esc(when) + "（UTC+8）。" +
      "勝＝淨 R&gt;0（含成本）；任一層滿 30 筆才顯示校準勝率（Laplace 平滑＋95% 區間＋平均淨 R），" +
      "未滿只顯示 n/30。分數區間為後台封存分數定義（±35/±55門檻），網站即時分數（±55/65/70）不塞入此區間。校準只供參考，不加分、不放寬門檻、不保證獲利；紙上／回測為歷史結果、非真實交易，不代表未來。</p>" +
      (snap.sources ? '<div class="pool-info count"><b>多來源校準</b>' +
        Object.keys(snap.sources).map(function (k) {
          var g = snap.sources[k];
          return "<div>" + esc(g.label || k) + "：" + esc(fmtGroup(g)) +
            (g && Number.isInteger(g.open) && g.open >= 0 ? "（追蹤中 " + g.open + " 筆）" : "") + "</div>";
        }).join("") +
        (snap.combined ? "<div><b>綜合估計</b>：" +
          (typeof snap.combined.win_rate_estimate==="number"
              && Number.isFinite(snap.combined.win_rate_estimate)
              && snap.combined.win_rate_estimate>=0&&snap.combined.win_rate_estimate<=1
              && typeof snap.combined.weighted_n==="number"
              && Number.isFinite(snap.combined.weighted_n)&&snap.combined.weighted_n>=30
              && Number.isInteger(snap.combined.actual_n)&&snap.combined.actual_n>=30
              && typeof snap.combined.avg_net_r_estimate==="number"
              && Number.isFinite(snap.combined.avg_net_r_estimate)
              && Math.abs(snap.combined.avg_net_r_estimate)<=10
            ? "勝率約 " + pct(snap.combined.win_rate_estimate) +
              "，平均淨 " + fmtR(snap.combined.avg_net_r_estimate) +
              "（實際 n=" + snap.combined.actual_n + " · 加權 n=" + (Number.isInteger(snap.combined.weighted_n) ? snap.combined.weighted_n : snap.combined.weighted_n.toFixed(1)) + "，多來源綜合估計非實盤）"
            : "樣本不足/欄位異常") + "；" + esc(forwardText(snap.combined))
              + esc(snap.combined.note || "") + "</div>" : "") +
        "</div>" : "") +
      '<div class="pool-info count"><b>分數區間</b>' + rows + "</div>" +
      '<div class="pool-info count"><b>每幣</b>' + symRows + "</div>";
  }
  var tries = 0, lastLoadAt = 0, loading = false;
  function load() {
    if (loading) return; loading = true; lastLoadAt = Date.now();
    fetch("calibration-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) {
        var genOk = j && typeof j.generated_at_ms==="number"
          && Number.isFinite(j.generated_at_ms)&&j.generated_at_ms>0
          && j.generated_at_ms<=Date.now()+60000
          && Date.now()-j.generated_at_ms<=7*86400e3;
        if (!genOk || j.version !== 2 || j.score_version !== "v1" || !groupOk(j.overall)) throw new Error("calibration stale/invalid");
        snap = j; loadFailed = false; tries = 0; renderPanel();
      })
      .catch(function () {
        loadFailed = true; renderPanel();
        if (++tries <= 10) (function(){var t=setTimeout(load,60000);if(t&&t.unref)t.unref();})();
      })
      .finally(function () { loading = false; });
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && (loadFailed || Date.now() - lastLoadAt > 15 * 60000)) load();
  });
  if (typeof setInterval === "function")
    setInterval(function () { if (!document.hidden && Date.now() - lastLoadAt >= 15 * 60000) load(); }, 15 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="calibration-snapshot.json"){load();}});
  window.DHCalib = { short: short, forItem: forItem, lookup: lookup,
                     bucketLabel: bucketLabel, _fmtGroup: fmtGroup,
                     _setSnap: function (j, failed) { snap = j;
                       if (failed !== undefined) loadFailed = !!failed; renderPanel(); } };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", function () { renderPanel(); idle(load); });
  else { renderPanel(); idle(load); }
})();
