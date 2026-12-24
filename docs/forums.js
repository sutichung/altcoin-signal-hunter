"use strict";
/* 論壇情緒面板：StockTwits / Hacker News / CoinGecko trending /
   Telegram 公開頻道（免費公開來源）。Binance Square 官方 API 只有
   發文、無讀取端點，不逆向未公開端點。
   硬規則：論壇熱度與情緒永不單獨產生合格訊號、不加分、不放寬
   門檻；極端一致看多=擁擠風險警告不追，極端恐慌=只觀察不接刀；
   情緒為關鍵字估計（部分 StockTwits 為使用者自標）；快照偏舊標示
   降級為背景。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function snapTime(ts) {
    return ts ? new Date(ts).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "時間不明";
  }
  function topConclusion(d) {
    var top = (d.coin_heat || []).slice(0, 3);
    if (!top.length) return "論壇資料缺失，fail-closed 不給結論。";
    return top.map(function (c) {
      return c.symbol + "：" + (c.conclusion && c.conclusion.text || "無結論");
    }).join("；") + "。論壇面永不單獨產生合格訊號。";
  }
  function render(d) {
    var anchor = document.getElementById("flowDetails")
      || document.getElementById("optionsDetails")
      || document.getElementById("liqDetails");
    if (!anchor || document.getElementById("forumsDetails")) return;
    var genMs = Date.parse(d.generated_at || "");
    var ageH = isFinite(genMs)
      ? Math.max(0, Math.round((Date.now() - genMs) / 3600e3)) : null;
    var stale = ageH == null || ageH > 3;
    var html = '<details class="panel liq-panel" id="forumsDetails">'
      + '<summary>論壇情緒 · StockTwits/HN/Telegram <span class="liq-sum">快照 '
      + snapTime(d.generated_at)
      + (ageH == null ? "" : "（" + ageH + " 小時前）")
      + (stale ? " · ⚠偏舊只作背景" : "") + "</span></summary><div>"
      + '<div class="observe-note">' + esc(topConclusion(d)) + "</div>"
      + '<p class="pool-info">' + esc(d.note || "") + "</p>";
    (d.coin_heat || []).slice(0, 10).forEach(function (c) {
      html += '<p class="pool-info"><b>' + esc(c.symbol) + "</b> 提及 "
        + esc(c.mentions) + " 次（多" + esc(c.bullish) + "/空"
        + esc(c.bearish) + "/中" + esc(c.neutral)
        + (c.shill_flagged ? " · 疑似喊單" + esc(c.shill_flagged) + "已降權" : "")
        + "）<br>" + esc(c.conclusion && c.conclusion.text) + "</p>";
    });
    var trend = (d.trending_coins_coingecko || []).slice(0, 8)
      .map(function (t) { return t.symbol; }).join(" · ");
    if (trend) html += '<p class="pool-info">CoinGecko 熱搜：'
      + esc(trend) + "（熱搜只代表關注度，不代表買點）</p>";
    html += '<p class="pool-info"><b>熱門討論</b></p>';
    (d.hot_posts || []).slice(0, 12).forEach(function (p) {
      html += '<p class="pool-info">[' + esc(p.source) + "] "
        + (p.url ? '<a href="' + esc(/^https?:\/\//i.test(p.url||'')?p.url:'#') + '" target="_blank" rel="noopener noreferrer">'
          + esc(p.title) + "</a>" : esc(p.title))
        + (p.shill ? " ⚠疑似喊單已降權" : "") + "</p>";
    });
    var failed = (d.sources || []).filter(function (s) { return !s.ok; });
    if (failed.length) html += '<p class="pool-info">未接通來源（誠實標缺失）：'
      + esc(failed.map(function (s) { return s.source; }).join("、"))
      + "</p>";
    html += "</div></details>";
    anchor.insertAdjacentHTML("afterend", html);
  }
  window.DHForums = { _topConclusion: topConclusion };
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  idle(function(){ fetch("forums-snapshot.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(render).catch(function () { /* 快照未上線不顯示，不造假 */ }); });
})();
