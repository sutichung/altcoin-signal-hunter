"use strict";
/* 安全/風險專區：市場恐懼指標＋被盜事件＋各鏈流出異常＋問題幣
   ＋大戶錢包觀測（公開標籤地址）。
   硬規則：只警告降級，永不產生合格訊號、不加分、不放寬門檻；
   極端恐懼≠買點、極端貪婪=擁擠警告；單源事件未查證不下結論；
   TVL 下滑含價格因素不等於被盜；大戶餘額為 RPC 快照、非即時
   轉帳監控，單一異動不下方向結論。 */
(function () {
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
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
  function snapTime(ts) {
    var ms = typeof ts === "number" ? ts : parseTs(ts);
    return Number.isFinite(ms) && ms > 0 && ms <= 8640000000000000 ? new Date(ms).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23" }) : "時間不明";
  }
  function usd(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "缺失";
    var a = Math.abs(v), s = v < 0 && a >= 0.5 ? "-" : "";
    var u = [[1e12,"T",2],[1e9,"B",2],[1e6,"M",1],[1e3,"K",0]];
    for (var i = 0; i < u.length; i++) {
      if (a >= u[i][0]) {
        var t = (a / u[i][0]).toFixed(u[i][2]);
        if (Number(t) >= 1000 && i > 0) return s + "$" + (a / u[i-1][0]).toFixed(u[i-1][2]) + u[i-1][1];
        return s + "$" + t + u[i][1];
      }
    }
    var t0 = a.toFixed(0); return Number(t0) >= 1000 ? s + "$1.0K" : s + "$" + t0;
  }
  function val(v) { if (typeof v !== "number" || !Number.isFinite(v)) return "缺失";
    if (Number.isInteger(v)) return v.toLocaleString("zh-TW");
    var t = v.toFixed(2); return Number(t) === 0 ? "0.00" : t; }
  function pctVal(v) { if (typeof v !== "number" || !Number.isFinite(v)) return "缺失";
    var t = v.toFixed(2); return (Number(t) === 0 ? "0.00" : t) + "%"; }
  function topConclusion(d) {
    return d && typeof d.conclusion === "string" && d.conclusion
      ? d.conclusion : "風險資料缺失，fail-closed 不給結論。";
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
  function renderFail() {
    var zone = document.getElementById("whaleZone");
    var existing = document.getElementById("riskDetails");
    if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
      markRefreshFail(existing);
      var whale = document.getElementById("whaleDetails");
      if (whale) markRefreshFail(whale);
      return;
    }
    if (!zone || existing) return;
    zone.innerHTML = '<details class="panel liq-panel count" id="riskDetails" data-dh-fail="1" open>'
      + '<summary>安全/風險專區 · 恐懼指標/被盜/鏈流出 <span class="liq-sum">⚠快照暫缺</span></summary><div>'
      + '<p class="pool-info">風險快照讀不到（抓取失敗或格式異常），fail-closed 不能宣稱無異常、不作方向依據；背景自動重試，稍後切回或重開頁面也會重抓。市場風險只警告降級，不保證獲利。</p>'
      + "</div></details>";
  }
  function render(d) {
    var zone = document.getElementById("whaleZone");
    if (!zone) return;
    var existing = document.getElementById("riskDetails");
    var riskWasOpen = existing ? !!existing.open : true;
    var whaleExisting = document.getElementById("whaleDetails");
    var whaleWasOpen = whaleExisting ? !!whaleExisting.open : true;
    if (!d || typeof d !== "object" || Array.isArray(d)) { renderFail(); return; }
    var genMs = parseTs(d.generated_at);
    var ageMs = Number.isFinite(genMs) && genMs > 0 && genMs <= Date.now()+60000
      ? Math.max(0, Date.now() - genMs) : null;
    var ageH = ageMs == null ? null : Math.floor(ageMs / 3600e3);
    var stale = ageMs == null || ageMs > 12 * 3600e3;
    var fgRaw = d.fear_greed;
    var fg = fgRaw && typeof fgRaw.value === "number" && Number.isFinite(fgRaw.value)
      && fgRaw.value >= 0 && fgRaw.value <= 100 ? fgRaw : null;
    function arr(v) { return Array.isArray(v) ? v.filter(function (x) { return x && typeof x === "object"; }) : []; }
    var hacks = arr(d.hacks_7d), hackNews = arr(d.hack_news),
        chainFlows = arr(d.chain_flows), problemCoins = arr(d.problem_coins);
    var html = '<details class="panel liq-panel count" id="riskDetails" open>'
      + "<summary>安全/風險專區 · 恐懼指標/被盜/鏈流出 "
      + '<span class="liq-sum">快照 ' + snapTime(d.generated_at)
      + (ageH == null ? "" : "（" + (ageH<1?"不到 1 小時前" : ageH + " 小時前") + "）")
      + (stale ? " · ⚠偏舊，只作背景" : "")
      + (fg ? " · 恐懼貪婪 " + fg.value : "") + "</span></summary><div>"
      + '<div class="observe-note">' + esc((stale ? "⚠偏舊只作背景：" : "") + topConclusion(d)) + "</div>"
      + '<p class="pool-info">' + esc(d.note || "缺失") + "</p>";
    if (fg) {
      html += '<p class="pool-info"><b>恐懼貪婪指數 ' + esc(fg.value)
        + "（" + esc(fg.label || "缺失") + "）</b> 昨日 " + val(fg.yesterday)
        + " · 一週前 " + val(fg.weekAgo) + " · 一月前 " + val(fg.monthAgo)
        + "<br>" + esc(fg.conclusion || "缺失") + "</p>";
    } else {
      html += '<p class="pool-info">恐懼貪婪指數來源缺失，不造假。</p>';
    }
    html += '<p class="pool-info"><b>近7天被盜事件（DefiLlama）'
      + (Array.isArray(d.hacks_7d) ? hacks.length + " 起，"
          + (d.hacks_total_usd_7d != null ? "合計 " + usd(d.hacks_total_usd_7d)
             : "已知小計 " + usd(d.hacks_known_usd_7d) + "（另 "
               + val(d.hacks_unknown_amount_count) + " 起金額缺失，不假裝總額）")
          : "來源缺失")
      + "</b></p>";
    if (Array.isArray(d.hacks_7d) && !hacks.length)
      html += '<p class="pool-info">近7天無被盜事件紀錄（來源正常回傳空清單）。</p>';
    hacks.slice(0, 10).forEach(function (h) {
      html += '<p class="pool-info">' + snapTime(h.ts) + " <b>" + esc(h.name || "缺失")
        + "</b>（" + esc((Array.isArray(h.chains)
            ? h.chains.filter(function (s) { return typeof s === "string" && s; }).join("/") : "") || "鏈不明") + "）"
        + usd(h.amountUsd) + (h.classification ? " · " + esc(h.classification) : "")
        + "<br>" + esc(h.conclusion || "缺失") + "</p>";
    });
    hackNews.slice(0, 5).forEach(function (n) {
      html += '<p class="pool-info">[新聞 ' + esc(n.verified === "multi" ? "多方查證" : n.verified === "samecamp" ? "單面多源未算查證" : n.verified === "dual" ? "雙源未達多方查證" : "單源未查證") + " "
        + esc(n.sourceCount) + "源] " + esc(n.title || "缺失")
        + "<br>" + esc(n.conclusion || "缺失") + "</p>";
    });
    html += '<p class="pool-info"><b>各鏈 TVL 流出掃描（前 15 大鏈）</b></p>';
    if (!chainFlows.length)
      html += '<p class="pool-info">鏈流出資料缺失，fail-closed 不能宣稱無流出異常。</p>';
    chainFlows.slice(0, 8).forEach(function (c) {
      html += '<p class="pool-info">' + (c.alert ? "⚠ " : "") + "<b>"
        + esc(c.chain || "缺失") + "</b> TVL " + usd(c.tvlUsd)
        + " · 1日 " + pctVal(c.chg1dPct) + " · 7日 " + pctVal(c.chg7dPct)
        + "<br>" + esc(c.conclusion || "缺失") + "</p>";
    });
    if (!d.stablecoins) html += '<p class="pool-info">穩定幣供應資料缺失，不造假。</p>';
    if (d.stablecoins) html += '<p class="pool-info"><b>穩定幣供應（USD 錨定）</b> '
      + usd(d.stablecoins.supplyUsd) + " · 1日 " + pctVal(d.stablecoins.chg1dPct)
      + " · 7日 " + pctVal(d.stablecoins.chg7dPct) + "<br>"
      + esc(d.stablecoins.conclusion || "缺失") + "</p>";
    if (!d.dex) html += '<p class="pool-info">DEX 量資料缺失，不造假。</p>';
    if (d.dex) html += '<p class="pool-info"><b>DEX 量</b> 24h '
      + usd(d.dex.volume24hUsd) + " · 1日 " + pctVal(d.dex.change1dPct) + "<br>" + esc(d.dex.conclusion || "缺失") + "</p>";
    if (!d.exchange_flow_proxy) html += '<p class="pool-info">交易所流量代理資料缺失（非全市場淨流入），不造假。</p>';
    if (d.exchange_flow_proxy) html += '<p class="pool-info">'
      + esc(d.exchange_flow_proxy.note || "缺失") + "<br>"
      + (Array.isArray(d.exchange_flow_proxy.assets)
          ? d.exchange_flow_proxy.assets.filter(function (a) { return a && typeof a === "object"; })
          : []).map(function (a) {
          return esc(a.ccy) + " 現貨主動買賣比 " + val(a.spotRatio24h)
            + " / 合約 " + val(a.swapRatio24h);
        }).join("；") + "</p>";
    html += '<p class="pool-info"><b>可能有問題的幣（'
      + (Array.isArray(d.problem_coins) ? problemCoins.length : "缺失") + " 檔）</b></p>";
    if (Array.isArray(d.problem_coins) && !problemCoins.length)
      html += '<p class="pool-info">目前無問題幣警告（來源正常回傳空清單，仍以硬門檻訊號為準）。</p>';
    problemCoins.slice(0, 12).forEach(function (c) {
      html += '<p class="pool-info"><b>' + esc(c.symbol) + "</b> "
        + esc(typeof c.level === "string" && c.level ? c.level : "警告") + "："
        + esc((Array.isArray(c.reasons)
            ? c.reasons.filter(function (s) { return typeof s === "string" && s; }) : []).join("；"))
        + "<br>" + esc(c.conclusion || "缺失") + "</p>";
    });
    var failed = Object.entries(d.sources || {})
      .filter(function (e) { return e[1] !== "ok"; });
    if (failed.length) html += '<p class="pool-info">未接通來源（誠實標缺失）：'
      + esc(failed.map(function (e) {
          return e[0] + " " + (typeof e[1] === "string" ? e[1] : "異常"); }).join("、"))
      + "</p>";
    html += '<p class="pool-info">市場風險只警告降級：不產生合格訊號、不保證獲利。</p></div></details>';
    /* 無障礙二審：整區取代保留焦點序位 */
    var focusIdx=window.__dhA11y?window.__dhA11y.cap(zone):-1;
    zone.innerHTML = html; /* 重抓成功整區取代：風險＋大戶年齡/結論一起更新，不凍結首渲染 */
    var riskEl0 = document.getElementById("riskDetails");
    if (riskEl0) riskEl0.open = riskWasOpen;
    /* 大戶錢包獨立專區（2026-12-23 使用者要求，不要埋在風險面板裡） */
    if (!document.getElementById("whaleDetails")) {
      var whales = arr(d.whales);
      var anomalies = whales.filter(function (w) { return w.anomaly === true; });
      var whaleIncomplete = !whales.length || whales.some(function (w) {
        return w.error || typeof w.stableUsd !== "number" || !Number.isFinite(w.stableUsd)
          || w.stableUsd < 0 || typeof w.bigInUsd4h !== "number"
          || !Number.isFinite(w.bigInUsd4h) || w.bigInUsd4h < 0
          || typeof w.bigOutUsd4h !== "number" || !Number.isFinite(w.bigOutUsd4h)
          || w.bigOutUsd4h < 0;
      });
      var whtml = '<details class="panel liq-panel count" id="whaleDetails" open>'
        + "<summary>大戶錢包觀測專區 "
        + '<span class="liq-sum">觀測 ' + whales.length + " 地址 · "
        + (anomalies.length ? "⚠ " + anomalies.length + " 個異常異動"
          : whaleIncomplete ? "資料不完整" : "無異常異動")
        + " · 快照 " + snapTime(d.generated_at)
        + (stale ? " · ⚠偏舊" : "") + "</span></summary><div>"
        + '<div class="observe-note">'
        + (stale ? "⚠偏舊只作背景、非現況。" : "")
        + (anomalies.length
            ? "結論：有異常異動（" + esc(anomalies.map(function (w) { return w.label; })
                .filter(function (s) { return typeof s === "string" && s; }).join("、") || "地址不明")
              + "），交易所大額淨流入=潛在賣壓警告不追多；單一異動不下方向結論，等主訊號判定。"
            : whaleIncomplete
              ? "結論：大戶錢包資料不完整，不能宣稱無異常異動，不作方向依據，等主訊號判定。"
              : "結論：目前無異常異動，大戶錢包平靜，不作方向依據，等主訊號判定。")
        + "</div>"
        + '<p class="pool-info">' + esc(d.whales_note || "公開標籤地址，Ethereum 主網。")
        + "<br>餘額為 RPC 快照＋近約 4 小時大額穩定幣轉帳掃描，非即時轉帳監控。</p>";
      if (!whales.length) whtml += '<p class="pool-info">觀測清單缺失，不造假。</p>';
      whales.forEach(function (w) {
        var netOk = typeof w.bigInUsd4h === "number" && Number.isFinite(w.bigInUsd4h) && w.bigInUsd4h >= 0
          && typeof w.bigOutUsd4h === "number" && Number.isFinite(w.bigOutUsd4h) && w.bigOutUsd4h >= 0;
        whtml += '<details class="card sig-row"><summary class="sig-head">'
          + '<span class="sig-l1"><h3 class="sym">' + esc(w.label || "缺失") + '</h3>'
          + '<span class="sig-status ' + (w.anomaly ? "watch-txt" : "muted-txt") + '">' + (w.anomaly ? "⚠ 異常" : "平靜") + '</span>'
          + '<span class="price mono">' + usd(w.stableUsd) + '</span>'
          + '<span class="chg mono">' + (w.stableChgPctVsPrev != null ? pctVal(w.stableChgPctVsPrev) : "—") + '</span></span>'
          + '<span class="sig-l2 mono">近 4h 大額淨流 ' + (netOk ? usd(w.bigInUsd4h - w.bigOutUsd4h) : "缺失（掃描未完成）") + ' · ' + esc(w.conclusion) + '</span></summary>'
          + '<div class="sig-detail"><p class="pool-info">' + (w.anomaly ? "⚠ 異常 " : "") + "<b>"
          + esc(w.label || "缺失") + "</b> " + (typeof w.address === "string" && w.address.length >= 12
              ? esc(w.address.slice(0, 8)) + "…" + esc(w.address.slice(-4)) : "地址缺失")
          + " · 穩定幣 " + usd(w.stableUsd)
          + " · ETH " + (typeof w.ethBalance === "number" && Number.isFinite(w.ethBalance)
              && w.ethBalance >= 0 ? w.ethBalance.toFixed(2) : "缺失")
          + (w.stableChgPctVsPrev != null
              ? " · 較上輪 " + pctVal(w.stableChgPctVsPrev) : "")
          + " · 近 4h 大額淨流 " + (netOk ? usd(w.bigInUsd4h - w.bigOutUsd4h) : "缺失（掃描未完成）")
          + "<br>來源：" + esc(w.source || "來源缺失") + "；" + esc(w.conclusion) + "</p></div></details>";
      });
      whtml += '<p class="pool-info">大戶觀測只警告：標籤為公開資料推估、可能誤判僅供參考，不作方向依據、不保證獲利。</p></div></details>';
      var riskEl = document.getElementById("riskDetails");
      if (riskEl) riskEl.insertAdjacentHTML("beforebegin", whtml);
      var whaleEl = document.getElementById("whaleDetails");
      if (whaleEl) whaleEl.open = whaleWasOpen;
      var navCount = document.getElementById("navWhaleCount");
      if (navCount) { navCount.textContent = anomalies.length ? "⚠" + anomalies.length : whales.length;
        navCount.setAttribute("role", "img");
        navCount.setAttribute("aria-label", anomalies.length ? "大戶異常異動 " + anomalies.length + " 個" : "觀測 " + whales.length + " 個大戶地址"); }
    }
    if (window.__dhA11y) window.__dhA11y.res(zone,focusIdx);
  }
  window.DHRisk = { _topConclusion: topConclusion, _render: render };
  var tries = 0, lastLoadAt = 0, loading = false;
  function load() {
    if (loading) return; /* 回前景/定期/重試併發不重疊抓，防舊回應蓋新快照 */
    loading = true; lastLoadAt = Date.now();
    fetch("risk-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 1) throw new Error("risk contract"); tries = 0; render(d); })
      .catch(function () { renderFail(); if (++tries <= 10) (function(){var t=setTimeout(load,60000);if(t&&t.unref)t.unref();})(); })
      .finally(function () { loading = false; });
  }
  load();
  /* 成功後也要更新：PWA 隔天回前景/長開時舊快照年齡標籤與結論會冒充現況。
     回前景逾15分鐘或失敗面板即重抓；前景每15分鐘檢查一次（重試上限用完也能恢復）。 */
  document.addEventListener("visibilitychange", function () {
    var el = document.getElementById("riskDetails");
    if (!document.hidden && ((el && el.getAttribute && el.getAttribute("data-dh-fail") === "1")
        || Date.now() - lastLoadAt > 15 * 60000)) load();
  });
  if (typeof setInterval === "function")
    setInterval(function () { if (!document.hidden && Date.now() - lastLoadAt >= 15 * 60000) load(); }, 15 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="risk-snapshot.json"){load();}});
})();
