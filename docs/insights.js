"use strict";
/* 分析摘要整合（2026-12-24）：只讀既有 snapshot，把結論一行放進
   既有面板，不新增分頁/模板、不改資料邏輯、不造假。
   抓不到顯示骨架；數字過期標時間。 */
(function () {
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function get(url) {
    return fetch(url + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function line(id, parent, before) {
    var el = document.getElementById(id);
    if (el) return el;
    el = document.createElement("div");
    el.id = id;
    el.className = "pool-info";
    el.style.cssText = "margin:0 0 12px;font-size:13px";
    el.innerHTML = '<div class="skeleton" style="height:20px;margin:0"></div>';
    if (before && before.parentNode === parent) parent.insertBefore(el, before);
    else parent.appendChild(el);
    return el;
  }

  /* 總覽：結論條下加恐懼貪婪＋BTC 市佔一行 */
  function overview() {
    var strip = document.getElementById("conclusionStrip");
    if (!strip || !strip.parentNode) return;
    var el = line("insightOverview", strip.parentNode, strip.nextSibling);
    Promise.allSettled([get("risk-snapshot.json"), get("altcoin-context.json")])
      .then(function (rs) {
        var parts = [];
        var risk = rs[0].status === "fulfilled" ? rs[0].value : null;
        var ctx = rs[1].status === "fulfilled" ? rs[1].value : null;
        var fg = risk && risk.fear_greed;
        if (fg && fg.value != null)
          parts.push("恐懼貪婪 " + fg.value + "（" + esc(fg.label || "") + "）"
            + (fg.value <= 25 ? "極端恐懼不接刀" : fg.value >= 75 ? "極端貪婪不追高" : "情緒中性區"));
        var m = ctx && ctx.market;
        if (m && m.btcDominancePct != null)
          parts.push("BTC 市佔 " + Number(m.btcDominancePct).toFixed(1) + "%"
            + (m.btcDominancePct >= 57 ? "偏高，山寨承壓"
              : m.btcDominancePct <= 50 ? "偏低，山寨有空間" : "中性"));
        if (m && m.ethVsBtc24hPct != null)
          parts.push("ETH/BTC 24h " + (m.ethVsBtc24hPct >= 0 ? "+" : "")
            + Number(m.ethVsBtc24hPct).toFixed(2) + "%");
        el.textContent = parts.length ? parts.join(" · ")
          : "情緒與市佔資料暫缺，顯示骨架不造假";
      });
  }

  /* 量化：研究面板補多來源校準摘要與影子追蹤進度 */
  function quant(tries) {
    var panel = document.getElementById("researchPanel");
    if (!panel) { if (tries < 20) setTimeout(function () { quant(tries + 1); }, 500); return; }
    var host = panel.querySelector("div") || panel;
    var el = line("insightCalib", host, host.firstChild);
    get("calibration-snapshot.json").then(function (c) {
      var s = c.sources || {}, comb = c.combined || {};
      var sh = s.shadow_forward || {}, paper = s.paper || {}, oos = s.backtest_oos || {};
      var txt = "<b>多來源校準</b>：紙上 n=" + (paper.n || 0)
        + " · 影子前向結算 n=" + (sh.n || 0) + "、追蹤中 " + (sh.open || 0) + " 筆"
        + " · 回測樣本外 n=" + (oos.n || 0)
        + (oos.avg_net_r != null ? " 平均 " + (oos.avg_net_r >= 0 ? "+" : "")
            + Number(oos.avg_net_r).toFixed(3) + "R" : "")
        + (comb.win_rate_estimate != null
            ? "；綜合估計勝率約 " + (comb.win_rate_estimate * 100).toFixed(1)
              + "%（加權 n=" + comb.weighted_n + "，非實盤、不進門檻）"
            : "；綜合樣本不足不給勝率%");
      el.innerHTML = txt;
    }).catch(function () {
      el.textContent = "多來源校準快照暫缺，顯示骨架不造假";
    });
  }

  /* 聰明錢：頂尖/大戶結論一行 */
  function smart() {
    var tv = document.getElementById("tradersView");
    var wv = document.getElementById("whaleView");
    if (tv) {
      var elT = line("insightTraders", tv, tv.firstChild);
      get("traders-snapshot.json").then(function (t) {
        var rows = t.traders || [];
        if (!rows.length) { elT.textContent = "頂尖交易員快照暫缺，顯示骨架不造假"; return; }
        var dayPos = rows.filter(function (r) { return r.dayPnl > 0; }).length;
        var monthPos = rows.filter(function (r) { return r.monthPnl > 0; }).length;
        elT.textContent = "頂尖結論：追蹤 " + rows.length + " 位，今日獲利 "
          + dayPos + " 位、近月獲利 " + monthPos + " 位"
          + (dayPos * 2 < rows.length ? "，頂尖今日多數虧損，行情難做不跟單"
            : "，頂尖今日多數獲利，仍不單獨跟單");
      }).catch(function () { elT.textContent = "頂尖交易員快照暫缺，顯示骨架不造假"; });
    }
    if (wv) {
      var elW = line("insightWhales", wv, wv.firstChild);
      get("risk-snapshot.json").then(function (r) {
        var whales = r.whales || [];
        if (!whales.length) { elW.textContent = "大戶錢包快照暫缺，顯示骨架不造假"; return; }
        var anomaly = whales.filter(function (w) { return w.anomaly; }).length;
        var bigIn = whales.reduce(function (a, w) { return a + (w.bigInUsd4h || 0); }, 0);
        var bigOut = whales.reduce(function (a, w) { return a + (w.bigOutUsd4h || 0); }, 0);
        elW.textContent = "大戶結論：觀測 " + whales.length + " 個公開標籤錢包，異常 "
          + anomaly + " 個，近 4 小時大額流入 $" + Math.round(bigIn / 1e6) + "M／流出 $"
          + Math.round(bigOut / 1e6) + "M"
          + (bigIn > bigOut * 1.5 && bigIn > 1e7 ? "，交易所流入偏高留意賣壓不追多"
            : anomaly ? "，有異常異動只警告不做單" : "，無異常中性觀察");
      }).catch(function () { elW.textContent = "大戶錢包快照暫缺，顯示骨架不造假"; });
    }
  }

  function init() { overview(); quant(0); smart(); }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
