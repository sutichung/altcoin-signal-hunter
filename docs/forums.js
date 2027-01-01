"use strict";
/* 論壇情緒面板：StockTwits / Hacker News / CoinGecko / Telegram /
   Bluesky / Lemmy / Mastodon / 4chan / PTT Atom（已接線，後端 403 標缺口）
   （免費公開來源，實際成功/失敗以快照 sources 為準）。
   Reddit/Dcard/TradingView/Binance Square 無免費讀取源，
   快照以 ok:false 探測列誠實標缺口；Binance Square 官方 API 只有
   發文、無讀取端點，不逆向未公開端點。
   硬規則：論壇熱度與情緒永不單獨產生合格訊號、不加分、不放寬
   門檻；極端一致看多=擁擠風險警告不追，極端恐慌=只觀察不接刀；
   情緒為關鍵字估計（部分 StockTwits 為使用者自標）；快照偏舊標示
   降級為背景。 */
(function () {
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* 無時區日期字串（如 "2026-12-25 10:00:00"）Safari 解析為 Invalid Date、
     其他瀏覽器當裝置本地時區：裝置不在台北時會把舊快照算成新鮮（fail-open）。
     只接受帶 Z/offset 的 ISO 字串，其餘回 NaN 降偏舊 fail-closed。 */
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
  function snapTime(ts) {
    var ms = typeof ts === "number" ? ts : parseTs(ts);
    return Number.isFinite(ms) && ms > 0 && ms <= 8640000000000000 ? new Date(ms).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23" }) : "時間不明";
  }
  function count(v) { return Number.isInteger(v) && v >= 0 ? v : "缺失"; }
  function arr(v) { return Array.isArray(v) ? v.filter(function (x) { return x && typeof x === "object"; }) : []; }
  function topConclusion(d) {
    var top = arr(d && d.coin_heat).slice(0, 3);
    if (!top.length) return "論壇資料缺失，fail-closed 不給結論。";
    return top.map(function (c) {
      return (typeof c.symbol === "string" && /^[A-Z0-9]{2,15}$/.test(c.symbol) ? c.symbol : "未知幣") + "："
        + (c.conclusion && typeof c.conclusion.text === "string" && c.conclusion.text
           ? c.conclusion.text : "無結論");
    }).join("；") + "。論壇面永不單獨產生合格訊號。";
  }
  function renderFail() {
    var anchor = document.getElementById("flowDetails")
      || document.getElementById("optionsDetails")
      || document.getElementById("liqDetails");
    var existing = document.getElementById("forumsDetails");
    if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
      /* 重抓失敗舊面板加警示，不看起來健康；成功 outerHTML 取代即清除 */
      if (!(existing.getAttribute && existing.getAttribute("data-dh-refresh-fail") === "1")) {
        try { existing.setAttribute("data-dh-refresh-fail", "1"); } catch (e) {}
        var sum = existing.querySelector ? existing.querySelector(".liq-sum") : null;
        if (sum && sum.textContent.indexOf("本輪更新失敗") < 0)
          sum.textContent = "⚠本輪更新失敗（顯示上一份快照）· " + sum.textContent;
        if (existing.insertAdjacentHTML) existing.insertAdjacentHTML("beforeend",
          '<p class="pool-info" role="status">⚠ 本輪更新失敗：以上是上一份快照，只作背景；每 15 分鐘自動重試。</p>');
      }
      return;
    }
    if (!anchor || existing) return;
    anchor.insertAdjacentHTML("afterend",
      '<details class="panel liq-panel count" id="forumsDetails" data-dh-fail="1">'
      + '<summary>論壇情緒 · 多論壇彙整 <span class="liq-sum">⚠快照暫缺</span></summary><div>'
      + '<p class="pool-info">論壇快照讀不到（抓取失敗或格式異常），fail-closed 不顯示假情緒、不作方向依據；每 15 分鐘自動重試，切回頁面也會重抓。論壇情緒永不單獨產生合格訊號、不保證獲利。</p>'
      + "</div></details>");
  }
  function render(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) { renderFail(); return; }
    var anchor = document.getElementById("flowDetails")
      || document.getElementById("optionsDetails")
      || document.getElementById("liqDetails");
    var existing = document.getElementById("forumsDetails");
    if (!anchor && !existing) return;
    var wasOpen = !!(existing && existing.open);
    var genMs = parseTs(d.generated_at);
    var ageMs = Number.isFinite(genMs) && genMs > 0 && genMs <= Date.now()+60000
      ? Math.max(0, Date.now() - genMs) : null;
    var ageH = ageMs == null ? null : Math.floor(ageMs / 3600e3);
    var stale = ageMs == null || ageMs > 3 * 3600e3; /* 精確判斷：3.4h 不可四捨五入成未偏舊 */
    var html = '<details class="panel liq-panel count" id="forumsDetails">'
      + '<summary>論壇情緒 · 多論壇彙整 <span class="liq-sum">快照 '
      + snapTime(d.generated_at)
      + (ageH == null ? "" : "（" + (ageH<1?"不到 1 小時前" : ageH + " 小時前") + "）")
      + (stale ? " · ⚠偏舊只作背景" : "") + "</span></summary><div>"
      + '<div class="observe-note">' + esc((stale ? "⚠偏舊只作背景：" : "") + topConclusion(d)) + "</div>"
      + '<p class="pool-info">' + esc(d.note || "缺失") + "</p>";
    if (!arr(d.coin_heat).length)
      html += '<p class="pool-info">幣種熱度資料缺失，fail-closed 不給結論。</p>';
    arr(d.coin_heat).slice(0, 10).forEach(function (c) {
      html += '<p class="pool-info"><b>' + esc(c.symbol || "缺失") + "</b> 提及 "
        + count(c.mentions) + " 次（多" + count(c.bullish) + "/空"
        + count(c.bearish) + "/中" + count(c.neutral)
        + (Number.isInteger(c.shill_flagged) && c.shill_flagged > 0
          ? " · 疑似喊單" + c.shill_flagged + "已降權" : "")
        + "）<br>" + esc((c.conclusion && c.conclusion.text) || "缺失") + "</p>";
    });
    var trend = arr(d.trending_coins_coingecko).slice(0, 8)
      .map(function (t) { return t.symbol; })
      .filter(function (s) { return typeof s === "string" && s; }).join(" · ");
    if (trend) html += '<p class="pool-info">CoinGecko 熱搜：'
      + esc(trend) + "（熱搜只代表關注度，不代表買點）</p>";
    html += '<p class="pool-info"><b>熱門討論</b></p>';
    if (arr(d.hot_posts).length) html += '<ul class="news-list">';
    if (!arr(d.hot_posts).length)
      html += '<p class="pool-info">目前無熱門討論資料（來源缺失或無貼文），不造假。</p>';
    arr(d.hot_posts).slice(0, 12).forEach(function (p) {
      html += '<li class="pool-info" style="margin:0">[' + esc(p.source || "來源缺失") + "] "
        + (p.url && !p.shill ? '<a href="' + esc(/^https:\/\//i.test(p.url||'')?p.url:'#') + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(p.title) + '（新視窗開啟）">'
          + esc(p.title) + '<span aria-hidden="true">（新視窗）</span></a>' : esc(p.title)) /* 疑似喊單不給可點連結，避免把詐騙連結推給使用者 */
        + (p.shill ? " ⚠疑似喊單已降權" : "") + "</li>";
    });
    if (arr(d.hot_posts).length) html += "</ul>";
    var failed = arr(d.sources).filter(function (s) { return !s.ok; });
    if (failed.length) html += '<p class="pool-info">未接通來源（誠實標缺失）：'
      + esc(failed.map(function (s) { return s.source; })
          .filter(function (s) { return typeof s === "string" && s; }).join("、") || "來源不明")
      + "</p>";
    html += '<p class="pool-info">論壇情緒只供思考（關鍵字估計、部分為使用者自標，非事實查核；論壇可能喊單詐騙，勿跟單匯款）：極端一致看多＝擁擠警告不追，永不單獨產生合格訊號、不保證獲利。</p></div></details>';
    /* 無障礙二審：取代保留焦點序位，不丟回 body */
    var focusIdx=window.__dhA11y?window.__dhA11y.cap(existing):-1;
    if (existing && typeof existing.replaceWith === "function") {
      var wrap = document.createElement("div"); wrap.innerHTML = html;
      if (wrap.firstChild) existing.replaceWith(wrap.firstChild);
      var el = document.getElementById("forumsDetails"); if (el && wasOpen) el.open = true;
    } else {
      if (existing && existing.remove) existing.remove();
      anchor.insertAdjacentHTML("afterend", html);
      var el2 = document.getElementById("forumsDetails"); if (el2 && wasOpen) el2.open = true;
    }
    if (window.__dhA11y) window.__dhA11y.res(document.getElementById("forumsDetails"),focusIdx);
  }
  window.DHForums = { _topConclusion: topConclusion, _render: render };
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  var lastFetch = 0, fetching = false;
  function load() {
    if (fetching) return; fetching = true; lastFetch = Date.now();
    fetch("forums-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.kind !== "forum_sentiment_shadow" || (d.version !== undefined && d.version !== 1) || (d.status !== "ok" && d.status !== "partial")) throw new Error("forums contract"); render(d); }).catch(function () { renderFail(); })
      .finally(function () { fetching = false; });
  }
  idle(load);
  setInterval(function () { if (!document.hidden) load(); }, 15 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="forums-snapshot.json"){load();}}); /* 背景分頁不抓，回前景由 visibilitychange 補 */ /* 頁面開久了也要更新，不拿舊快照冒充現況 */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && Date.now() - lastFetch > 15 * 60000) load();
  });
})();
