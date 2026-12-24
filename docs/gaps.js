"use strict";
/* 缺口資料面板（2026-12-25）：解鎖日曆／持幣集中／交易所淨流入代理／美股 IV。
   免費公開源自建，全部診斷/警告 only：不加分、不放寬門檻、不產生合格訊號。
   缺口誠實標示：全市場淨流入、美股選擇權 OI/MaxPain 無免費源，不造假。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function num(v, d) { return v == null || !isFinite(v) ? "缺失" : Number(v).toFixed(d == null ? 1 : d); }
  function usd(v) {
    if (v == null || !isFinite(v)) return "缺失";
    var a = Math.abs(v), s = v < 0 ? "-" : "+";
    if (a >= 1e6) return s + "$" + (a / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return s + "$" + (a / 1e3).toFixed(0) + "K";
    return s + "$" + Math.round(a);
  }
  function render(d) {
    var view = document.getElementById("whaleView");
    if (!view || document.getElementById("gapsPanel")) return;
    var gen = d.generatedAt ? Date.parse(d.generatedAt) : null;
    var ageH = gen ? Math.max(0, Math.round((Date.now() - gen) / 3600e3)) : null;
    var staleMs = (d.freshness && d.freshness.staleAfterMs) || 6 * 3600e3;
    var stale = !gen || (Date.now() - gen) > staleMs;
    var unlocks = (d.unlocks && d.unlocks.events) || [];
    var soon = unlocks.filter(function (e) { return e.days != null && e.days <= 7; });
    var big = soon.filter(function (e) { return e.pctCirc != null && e.pctCirc >= 1; });
    var holders = (d.holders && d.holders.tokens) || [];
    var conc = holders.filter(function (t) { return t.top10Pct != null && t.top10Pct >= 50; });
    var nf = d.netflow || {};
    var us = (d.usOptions && d.usOptions.symbols) || [];
    var verdict = "結論："
      + (big.length ? "7天內大額解鎖 " + big.length + " 起（賣壓風險，不追多）" : "7天內無大額解鎖")
      + " · 持幣集中 " + conc.length + "/" + holders.length + " 檔"
      + " · 淨流入代理 " + usd(nf.totalNetUsd4h) + "/4h"
      + (us.length ? " · 美股IV " + us.map(function (s) { return esc(s.symbol) + " " + (s.ivCurrent == null ? "缺失" : num(s.ivCurrent * 100) + "%"); }).join(" ") : "")
      + (stale ? " · ⚠快照偏舊，只作背景" : "");
    var html = '<section class="reco" id="gapsPanel" aria-label="解鎖與資金缺口資料">'
      + '<div class="reco-head"><h2>解鎖 · 持幣 · 淨流入 · 美股IV</h2>'
      + '<span class="reco-badge">免費源自建 · 診斷 only</span></div>'
      + '<div class="observe-note">' + verdict
      + (ageH == null ? "" : "（快照 " + ageH + " 小時前）") + "</div>";
    html += '<p class="pool-info"><b>解鎖日曆</b>（' + esc(d.unlocks && d.unlocks.source) + "）<br>"
      + (soon.length ? soon.slice(0, 8).map(function (e) {
          return esc(e.symbol) + " " + esc(e.date) + "（" + e.days + "天"
            + (e.pctCirc == null ? "，量未明" : "，" + num(e.pctCirc) + "%流通") + "）";
        }).join("、") : "7 天內無事件")
      + "<br>" + esc(d.unlocks && d.unlocks.note) + "</p>";
    html += '<p class="pool-info"><b>持幣集中</b>（' + esc(d.holders && d.holders.source) + "）<br>"
      + holders.map(function (t) {
          return esc(t.symbol) + " 前10 " + (t.top10Pct == null ? "缺失" : num(t.top10Pct) + "%");
        }).join("、")
      + "<br>" + esc(d.holders && d.holders.note) + "</p>";
    html += '<p class="pool-info"><b>交易所淨流入代理</b>（' + esc(nf.source) + "）<br>"
      + esc(nf.verdict || "缺失") + "，合計 " + usd(nf.totalNetUsd4h) + "/"
      + esc(nf.windowHours || 4) + "h<br>" + esc(nf.note) + "</p>";
    html += '<p class="pool-info"><b>美股選擇權 IV</b>（' + esc(d.usOptions && d.usOptions.source) + "）<br>"
      + (us.length ? us.map(function (s) {
          return esc(s.symbol) + " IV " + num(s.ivCurrent == null ? null : s.ivCurrent * 100)
            + "%（" + esc(s.date) + "）" + (s.verdict ? "：" + esc(s.verdict) : "");
        }).join("<br>") : "缺失")
      + "<br>" + esc(d.usOptions && d.usOptions.note) + "</p>";
    if (d.errors && d.errors.length) {
      html += '<p class="pool-info">⚠ 本輪部分來源失敗：'
        + d.errors.map(function (e) { return esc(typeof e === "string" ? e : (e.source || e.message || "未知")); }).join("、")
        + "，缺失不造假。</p>";
    }
    html += "</section>";
    view.appendChild(Object.assign(document.createElement("div"),
      { innerHTML: html }).firstChild);
  }
  function load() {
    fetch("gaps-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) render(d); })
      .catch(function () { /* 抓不到不顯示假資料 */ });
  }
  if (window.requestIdleCallback) requestIdleCallback(load, { timeout: 2500 });
  else setTimeout(load, 600);
})();
