"use strict";
/* 缺口資料面板（2026-12-25）：解鎖日曆／持幣集中／交易所淨流入代理／美股 IV。
   免費公開源自建，全部僅供診斷/警告：不加分、不放寬門檻、不產生合格訊號。
   缺口誠實標示：全市場淨流入、美股選擇權 OI/Max Pain 無免費源，不造假。 */
(function () {
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function num(v, d) { if (typeof v !== "number" || !Number.isFinite(v)) return "缺失";
    var dd = d == null ? 1 : d, t = v.toFixed(dd); return Number(t) === 0 ? (0).toFixed(dd) : t; }
  function fin(v) { return typeof v === "number" && Number.isFinite(v) ? v : null; }
  function usd(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "缺失";
    var a = Math.abs(v), s = v < 0 && a >= 0.5 ? "-" : "+";
    var u = [[1e9, "B", 2], [1e6, "M", 1], [1e3, "K", 0]];
    for (var i = 0; i < u.length; i++) {
      if (a >= u[i][0]) {
        var t = (a / u[i][0]).toFixed(u[i][2]);
        if (Number(t) >= 1000 && i > 0) return s + "$" + (a / u[i-1][0]).toFixed(u[i-1][2]) + u[i-1][1];
        return s + "$" + t + u[i][1];
      }
    }
    var t0 = a.toFixed(0); return Number(t0) >= 1000 ? s + "$1.0K" : s + "$" + t0;
  }
  /* 無時區日期字串 Safari 為 Invalid Date、其他瀏覽器當裝置本地時區，
     裝置不在台北時會把舊快照算成新鮮；只接受帶 Z/offset 的 ISO。 */
  function parseTs(v) {
    if (typeof v !== "string") return NaN;
    var t = v.trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(t);
    if (!m) return NaN;
    /* Date.parse 會把 2/30、24:00 滾動成有效日期，畸形時間不得冒充新鮮快照 */
    var y = +m[1], mo = +m[2], d = +m[3], hh = +m[4], mi = +m[5], ss = m[6] == null ? 0 : +m[6];
    var dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28,
      31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (!dim || d < 1 || d > dim || hh > 23 || mi > 59 || ss > 59) return NaN;
    if (m[7].toUpperCase() !== "Z") {
      var off = m[7].replace(":", "");
      if (+off.slice(1, 3) > 14 || +off.slice(3, 5) > 59) return NaN;
    }
    return Date.parse(t);
  }
  /* 可觀測性：重抓失敗時舊面板不得看起來健康——摘要加警示＋面板內橫幅，
     明說顯示的是上一份快照；下次重抓成功整面板取代即清除。 */
  function markRefreshFail(el) {
    if (!el || (el.getAttribute && el.getAttribute("data-dh-refresh-fail") === "1")) return;
    try { el.setAttribute("data-dh-refresh-fail", "1"); } catch (e) {}
    var sum = el.querySelector ? el.querySelector(".liq-sum, .reco-badge") : null;
    if (sum && sum.textContent.indexOf("本輪更新失敗") < 0)
      sum.textContent = "⚠本輪更新失敗（顯示上一份快照）· " + sum.textContent;
    if (el.insertAdjacentHTML) el.insertAdjacentHTML("beforeend",
      '<p class="pool-info" role="status">⚠ 本輪更新失敗（抓取失敗或格式異常）：以上是上一份快照，'
      + '年齡以摘要時間為準，只作背景、不作現況依據；背景自動重試。</p>');
  }
  /* 無障礙二審：整面板取代保留焦點（共用 helper 在 push.js） */
  var swapPanel=(window.__dhA11y&&window.__dhA11y.swap)||function(e,h,f){
    var w=document.createElement("div");w.innerHTML=h;
    if(e&&e.replaceWith&&w.firstChild){var o=e.open,n=w.firstChild;e.replaceWith(n);
      if("open"in n)n.open=o;}
    else{if(e&&e.remove)e.remove();f();}};
  function renderFail() {
    var view = document.getElementById("whaleView");
    var existing = document.getElementById("gapsPanel");
    if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
      markRefreshFail(existing); return;
    }
    if (!view || existing) return;
    view.appendChild(Object.assign(document.createElement("div"),
      { innerHTML: '<section class="reco count" id="gapsPanel" data-dh-fail="1" aria-label="解鎖與資金缺口資料">'
        + '<div class="reco-head"><h2>解鎖 · 持幣 · 淨流入 · 美股 IV</h2>'
        + '<span class="reco-badge">⚠快照暫缺</span></div>'
        + '<p class="pool-info">缺口快照讀不到（抓取失敗或格式異常），fail-closed 不顯示假資料、不作方向依據；背景自動重試，稍後切回或重開頁面也會重抓。僅供診斷，不保證獲利。</p></section>' }).firstChild);
  }
  function render(d) {
    var view = document.getElementById("whaleView");
    if (!view) return;
    var existing = document.getElementById("gapsPanel"); /* 重抓成功整面板取代 */
    if (!d || typeof d !== "object" || Array.isArray(d)) { renderFail(); return; }
    var gen = typeof d.generatedAt === "number" ? d.generatedAt : parseTs(d.generatedAt);
    var genOk = Number.isFinite(gen) && gen > 0 && gen <= Date.now() + 60000;
    var ageH = genOk ? Math.floor(Math.max(0, Date.now() - gen) / 3600e3) : null;
    var staleMs = fin(d.freshness && d.freshness.staleAfterMs) > 0
        && d.freshness.staleAfterMs <= 24 * 3600e3
      ? d.freshness.staleAfterMs : 6 * 3600e3; /* 上限24h，壞值不讓快照永遠新鮮 */
    var stale = !genOk || (Date.now() - gen) > staleMs;
    function arr(v) { return Array.isArray(v) ? v.filter(function (x) { return x && typeof x === "object"; }) : []; }
    var unlocks = arr(d.unlocks && d.unlocks.events);
    /* 解鎖倒數以台北日曆日重算，不信快照產生時的 e.days：跨台北午夜後
       舊 days 會多算一天、已過期事件還掛在 7天內。日期無效/已過 fail-closed 排除。
       台北無 DST，UTC+8 平移取日曆日精確，不受裝置時區影響。 */
    var taipeiToday = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    var unlockDays = function (e) {
      if (!e || typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
      var t = Date.parse(e.date + "T00:00:00Z");
      if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== e.date) return null;
      return Math.round((t - Date.parse(taipeiToday + "T00:00:00Z")) / 86400e3);
    };
    var soon = unlocks.filter(function (e) { var dd = unlockDays(e); return dd != null && dd >= 0 && dd <= 7; });
    var big = soon.filter(function (e) { return fin(e.pctCirc) != null && e.pctCirc >= 1 && e.pctCirc <= 100; });
    /* 量未明（pctCirc 缺失/異常）的近期解鎖可能是大額，結論不得宣稱無大額 */
    var unknownUnlock = soon.filter(function (e) {
      return fin(e.pctCirc) == null || e.pctCirc < 0 || e.pctCirc > 100; });
    var holders = arr(d.holders && d.holders.tokens);
    var conc = holders.filter(function (t) { return fin(t.top10Pct) != null && t.top10Pct >= 50 && t.top10Pct <= 100; });
    var nf = d.netflow || {};
    var us = arr(d.usOptions && d.usOptions.symbols);
    var verdict = (stale ? "結論（⚠快照偏舊，以下只作背景、非現況）：" : "結論：")
      + (big.length ? "7天內大額解鎖 " + big.length + " 起（賣壓風險，不追多）"
          + (unknownUnlock.length ? "，另量未明 " + unknownUnlock.length + " 起" : "")
        : unknownUnlock.length ? "7天內解鎖量未明 " + unknownUnlock.length + " 起，不能宣稱無大額解鎖（賣壓未明，不追多）"
        : unlocks.length ? "7天內無大額解鎖" : "解鎖資料缺失，不能宣稱無解鎖")
      + " · 持幣集中 " + (holders.length ? conc.length + "/" + holders.length + " 檔" : "缺失")
      + " · 淨流入代理（非全市場）" + usd(nf.totalNetUsd4h) + "/" + (fin(Number(nf.windowHours)) > 0 ? Number(nf.windowHours) : 4) + "h"
      + (us.length ? " · 美股 IV（EOD 日資料）" + us.map(function (s) { return esc(s.symbol) + " " + (fin(s.ivCurrent) == null || s.ivCurrent < 0 || s.ivCurrent > 5 ? "缺失" : num(s.ivCurrent * 100) + "%"); }).join(" ") : "")
      + (stale ? " · ⚠快照偏舊，只作背景" : "");
    var html = '<section class="reco count" id="gapsPanel" aria-label="解鎖與資金缺口資料">'
      + '<div class="reco-head"><h2>解鎖 · 持幣 · 淨流入 · 美股 IV</h2>'
      + '<span class="reco-badge">免費源自建 · 僅供診斷</span></div>'
      + '<div class="observe-note">' + verdict
      + (ageH == null ? "" : "（快照 " + (ageH<1?"不到 1 小時前" : ageH + " 小時前") + "）") + "</div>";
    html += '<p class="pool-info"><b>解鎖日曆</b>（' + esc((d.unlocks && d.unlocks.source) || "來源缺失") + "）<br>"
      + (soon.length ? soon.slice(0, 8).map(function (e) {
          return esc(e.symbol) + " " + esc(e.date) + "（" + unlockDays(e) + "天"
            + (fin(e.pctCirc) == null || e.pctCirc < 0 || e.pctCirc > 100 ? "，量未明" : "，" + num(e.pctCirc) + "%流通") + "）";
        }).join("、") : unlocks.length ? "7天內無事件" : "解鎖事件資料缺失，不造假")
      + "<br>" + esc((d.unlocks && d.unlocks.note) || "缺失") + "</p>";
    html += '<p class="pool-info"><b>持幣集中</b>（' + esc((d.holders && d.holders.source) || "來源缺失") + "）<br>"
      + (holders.length ? holders.map(function (t) {
          return esc(t.symbol) + " 前 10 " + (fin(t.top10Pct) == null || t.top10Pct < 0 || t.top10Pct > 100 ? "缺失" : num(t.top10Pct) + "%");
        }).join("、") : "持幣資料缺失，不造假")
      + "<br>" + esc((d.holders && d.holders.note) || "缺失") + "</p>";
    html += '<p class="pool-info"><b>交易所淨流入代理</b>（' + esc(nf.source || "來源缺失") + "）<br>"
      + esc(nf.verdict || "缺失") + "，合計 " + usd(nf.totalNetUsd4h) + "/"
      + esc(nf.windowHours || 4) + "h<br>" + esc(nf.note || "缺失") + "</p>";
    html += '<p class="pool-info"><b>美股選擇權 IV</b>（' + esc((d.usOptions && d.usOptions.source) || "來源缺失") + "）<br>"
      + (us.length ? us.map(function (s) {
          return esc(s.symbol) + " IV " + num(fin(s.ivCurrent) == null || s.ivCurrent < 0 || s.ivCurrent > 5 ? null : s.ivCurrent * 100)
            + "%（" + esc(s.date || "缺失") + "）" + (s.verdict ? "：" + esc(s.verdict) : "");
        }).join("<br>") : "缺失")
      + "<br>" + esc((d.usOptions && d.usOptions.note) || "缺失") + "</p>";
    if (Array.isArray(d.errors) && d.errors.length) {
      html += '<p class="pool-info">⚠ 本輪部分來源失敗：'
        + d.errors.map(function (e) { return esc(typeof e === "string" ? e : (e && (e.source || e.message) || "未知")); }).join("、")
        + "，缺失不造假。</p>";
    }
    html += '<p class="pool-info">缺口補源僅供診斷：只警告降級，不加分、不放寬門檻、不保證獲利。</p></section>';
    swapPanel(existing, html, function () {
      view.appendChild(Object.assign(document.createElement("div"),
        { innerHTML: html }).firstChild); });
  }
  window.DHGaps = { _render: render };
  var tries = 0, lastLoadAt = 0, loading = false;
  function load() {
    if (loading) return; /* 回前景/定期/重試併發不重疊抓，防舊回應蓋新快照 */
    loading = true; lastLoadAt = Date.now();
    fetch("gaps-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 1 || (d.status !== "ok" && d.status !== "partial")) throw new Error("gaps contract"); tries = 0; render(d); })
      .catch(function () { renderFail(); if (++tries <= 10) (function(){var t=setTimeout(load,60000);if(t&&t.unref)t.unref();})(); })
      .finally(function () { loading = false; });
  }
  /* 成功後也要更新：PWA 隔天回前景/長開時舊快照年齡標籤與結論會冒充現況。
     回前景逾15分鐘或失敗面板即重抓；前景每15分鐘檢查一次（重試上限用完也能恢復）。 */
  document.addEventListener("visibilitychange", function () {
    var el = document.getElementById("gapsPanel");
    if (!document.hidden && ((el && el.getAttribute && el.getAttribute("data-dh-fail") === "1")
        || Date.now() - lastLoadAt > 15 * 60000)) load();
  });
  if (typeof setInterval === "function")
    setInterval(function () { if (!document.hidden && Date.now() - lastLoadAt >= 15 * 60000) load(); }, 15 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="gaps-snapshot.json"){load();}});
  if (window.requestIdleCallback) requestIdleCallback(load, { timeout: 2500 });
  else setTimeout(load, 600);
})();
