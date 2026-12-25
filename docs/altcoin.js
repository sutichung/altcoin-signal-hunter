"use strict";
/* 山寨脈絡（後台 altcoin_context.mjs 每小時產生、隨約 4 小時排程發布）
   現貨/合約背離、族群輪動、深度+假牆、市值結構、鏈上、事件日曆。
   只警告/降級，不加分、不放寬門檻；缺資料標示 fail-closed。 */
(function () {
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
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
    var anchor = document.getElementById("newsDetails");
    var existing = document.getElementById("altcoinDetails");
    if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
      markRefreshFail(existing); return;
    }
    if (!anchor || existing) return;
    anchor.insertAdjacentHTML("afterend",
      '<details class="panel liq-panel count" id="altcoinDetails" data-dh-fail="1">'
      + '<summary>山寨脈絡 · 背離/族群/深度/事件 <span class="liq-sum">⚠快照暫缺</span></summary><div>'
      + '<p class="pool-info">山寨脈絡快照讀不到（抓取失敗或格式異常），fail-closed 不用舊脈絡否決或背書訊號、不作方向依據；背景自動重試，稍後切回或重開頁面也會重抓。山寨脈絡只警告降級，不保證獲利。</p>'
      + "</div></details>");
  }
  function render(d) {
    var anchor = document.getElementById("newsDetails");
    if (!anchor) return;
    var existing = document.getElementById("altcoinDetails");
    var wasOpen = !!(existing && existing.open); /* 重抓成功整面板取代，年齡/結論才會更新 */
    if (!d || typeof d !== "object" || Array.isArray(d)) { renderFail(); return; }
    var coins = d.coins && typeof d.coins === "object" && !Array.isArray(d.coins) ? d.coins : {};
    var bad = Object.keys(coins).filter(function (s) { return coins[s] && typeof coins[s] === "object"
        && (coins[s].level === "downgrade" || coins[s].level === "warning"); })
      .sort(function (a, b) { return (coins[b].level === "downgrade") - (coins[a].level === "downgrade")
        || a.localeCompare(b); });
    var downN = bad.filter(function (s) { return coins[s].level === "downgrade"; }).length;
    var genOk = typeof d.generatedAt==="number"&&Number.isFinite(d.generatedAt)&&d.generatedAt>0&&d.generatedAt<=Date.now()+60000;
    var ageMs = genOk ? Math.max(0, Date.now() - d.generatedAt) : null;
    var ageMin = ageMs == null ? null : Math.floor(ageMs / 60000); /* 顯示取整，判定用精確 ageMs 與 index 守衛同窗 */
    /* 與守衛同窗：<=180新鮮；181-300偏舊仍否決；>300過期停用。
       4 小時發布+產生/Pages延遲正常最舊約5小時，3小時窗會系統性失效。 */
    var stale = ageMs == null || ageMs > 300 * 60000, aging = !stale && ageMs > 180 * 60000;
    var snapTime = genOk ? new Date(d.generatedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false, hourCycle: "h23"}) : "時間不明";
    var html = '<details class="panel liq-panel count" id="altcoinDetails">'
      + '<summary>山寨脈絡 · 背離/族群/深度/事件 <span class="liq-sum">'
      + (stale ? '（過期背景）' : '') + downN + ' 幣降級 · ' + (bad.length - downN) + ' 幣警告 · 快照 ' + snapTime + '（' + (ageMin==null?'時間異常':ageMin + ' 分鐘前') + '）' + (stale ? ' · ⚠已過期' : aging ? ' · 偏舊仍否決' : '') + '</span></summary><div>'
      + (stale ? '<p class="pool-info">⚠ 山寨脈絡快照已逾 5 小時過期：以下結論降級為背景參考，不用舊脈絡否決或背書訊號，等下次約 4 小時排程發布。</p>' : '')
      + (aging ? '<p class="pool-info">快照 ' + snapTime + ' 已 ' + ageMin + ' 分鐘（偏舊）：後台每小時產生但約 4 小時才發布，5 小時窗內降級仍否決做多（假否決只漏訊號、不用舊脈絡背書）；逾 5 小時停用。警告（warning）只提醒不否決，降級（downgrade）才否決。</p>' : '<p class="pool-info">快照 ' + snapTime + '（' + (ageMin==null?'時間異常':ageMin + ' 分鐘前') + '，5 小時窗內）：降級才否決做多，警告只提醒。</p>')
      + ((d.market && d.market.sectorConclusion) ? '<p class="pool-info">' + esc(d.market && d.market.sectorConclusion) + '</p>' : '')
      + ((d.market && d.market.onchain && d.market.onchain.conclusion) ? '<p class="pool-info">' + esc(d.market && d.market.onchain && d.market.onchain.conclusion) + '</p>' : '')
      + ((d.market && d.market.eventConclusion) ? '<p class="pool-info">' + esc(d.market && d.market.eventConclusion) + '</p>' : '')
      + ((d.unlockNote) ? '<p class="pool-info">' + esc(d.unlockNote) + '</p>' : '')
      + ((d.aggNote) ? '<p class="pool-info">' + esc(d.aggNote) + '</p>' : '')
      + '<p class="pool-info">可交易四家 OKX／Binance／Bitget／Bybit：後端快照缺失或過期欄位（Bybit/Binance 後端地區封鎖為常態缺失）由手機直連官方公開網域補抓，標示來源與時間；直連失敗誠實標缺失 fail-closed，不用舊快照冒充即時。</p>'
      + '<div id="altcoinPhoneSupplement"><p class="pool-info">手機直連補抓中…</p></div>';
    bad.slice(0, 20).forEach(function (s) {
      var c = coins[s];
      html += '<p class="pool-info"><b>' + esc(s) + '</b> '
        + (stale ? "（過期背景）" : "") + (c.level === "downgrade" ? "⚠降級" : "⚠警告") + '：' + esc(c.conclusion || "結論缺失，fail-closed 不追單")
        + '<br>' + esc((Array.isArray(c.reasons) ? c.reasons.filter(function (r) { return typeof r === "string" && r; }) : []).join("；") || "原因缺失，fail-closed 不追單") + '</p>';
    });
    if (bad.length > 20) html += '<p class="pool-info">降級＋警告共 ' + bad.length + ' 幣，僅列前 20 幣（降級優先）。</p>';
    if (!bad.length) html += '<p class="pool-info">' + (stale || !Object.keys(coins).length
      ? "山寨脈絡快照過期或幣種資料缺失，不能宣稱無警告，fail-closed 只作背景。"
      : "目前掃描幣山寨脈絡無警告（仍以硬門檻訊號為準）。") + '</p>';
    html += '<p class="pool-info">山寨脈絡只警告降級：不加分、不放寬門檻、不保證獲利。</p></div></details>';
    swapPanel(existing, html, function () { anchor.insertAdjacentHTML("afterend", html); });
    var el = document.getElementById("altcoinDetails"); if (el) el.open = wasOpen;
    supplement(d, bad.slice(0, 5), ageMs);
  }
  /* 後端缺失/過期 -> 手機直連補抓：Bybit/Binance 批量費率+OI（官方公開端點），
     OKX/Bitget 僅在後端來源失敗或快照偏舊（>180分）時補。只顯示、不改守衛判定。 */
  function fetchFirst(hosts, path) {
    var i = 0;
    function go() {
      if (i >= hosts.length) return Promise.reject(new Error("unreachable"));
      var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 12000);
      return fetch(hosts[i++] + path, { signal: ctrl.signal })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .catch(function (e) { if (i < hosts.length) return go(); throw e; })
        .finally(function () { clearTimeout(t); });
    }
    return go();
  }
  function apiNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v !== "string" || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) return null;
    var n = Number(v); return Number.isFinite(n) ? n : null;
  }
  /* 費率顯示 %/8h 前先正規化：間隔因幣而異（OKX WIF/PENGU 4h、Bitget
     370/927幣4h·6幣1h，2026-12-25實測），批量 ticker 本身無間隔欄位，
     另抓間隔表（Bybit instruments-info fundingInterval分鐘／Binance
     fundingInfo 只列調整幣·不在表=預設8h／Bitget contracts fundInterval），
     每家批量1次、只在補抓時打。間隔不明顯示缺失 fail-closed，不假設8h。 */
  function funding8h(f, intervalHours) {
    if (f == null || !Number.isFinite(f) || !(Math.abs(f) <= 0.1)) return null;
    if (intervalHours == null || !Number.isFinite(intervalHours)
        || intervalHours < 1 || intervalHours > 24) return null;
    var v = f * 8 / intervalHours;
    return Math.abs(v) <= 0.1 ? v : null;
  }
  function okxFundingIntervalHours(row) {
    if (!row) return null;
    var next = apiNum(row.fundingTime), prev = apiNum(row.prevFundingTime);
    if (next == null || prev == null || next <= prev) return null;
    var h = (next - prev) / 3600000;
    return Number.isInteger(h) && h >= 1 && h <= 24 ? h : null;
  }
  function freshTs(v, maxAge) {
    var n = apiNum(v), now = Date.now();
    return n != null && n > 0 && n <= now + 60000 && now - n <= maxAge;
  }
  /* 直連錯誤訊息消毒：損壞回應（null/HTML/型別全錯）會讓 Error 訊息變成
     "retCode undefined"/"Cannot read properties..."，只透傳可辨識的短錯誤碼。 */
  function errText(e) {
    var m = String(e || "");
    if (/\b(undefined|null|NaN)\b/.test(m)) return "回應格式異常";
    return /^(HTTP \d{3}|Bybit retCode -?\d+|Bitget code [\w-]{1,16}|OKX code [\w-]{1,16}|Bybit 資料過期|Binance fundingInfo not array|Bybit instruments empty|Bitget contracts empty|unreachable|Failed to fetch|Load failed|NetworkError.*|The operation was aborted.*|AbortError.*)$/.test(m)
      ? m : "回應格式異常";
  }
  function supplement(d, syms, ageMs) {
    var box = document.getElementById("altcoinPhoneSupplement");
    if (!box) return;
    if (!syms.length) syms = ["BTC"];
    var src = d.sources || {};
    var needOkx = (ageMs == null || ageMs > 180 * 60000) || src.okx_funding !== "ok";
    var needBitget = (ageMs == null || ageMs > 180 * 60000) || src.bitget_tickers !== "ok";
    var jobs = [
      fetchFirst(["https://api.bybit.com", "https://api.bytick.com"], "/v5/market/tickers?category=linear")
        .then(function (j) { if (j.retCode !== 0) throw new Error("Bybit retCode " + j.retCode);
          if (!freshTs(j.time, 120000)) throw new Error("Bybit 資料過期");
          var m = {}; ((j.result && j.result.list) || []).forEach(function (t) { m[t.symbol] = t; }); return { ex: "Bybit", map: m }; })
        .catch(function (e) { return { ex: "Bybit", err: String(e && e.message || e) }; }),
      fetchFirst(["https://fapi.binance.com", "https://www.binance.com"], "/fapi/v1/premiumIndex")
        .then(function (rows) { if (!Array.isArray(rows)) throw new Error("Binance premiumIndex not array"); var m = {}; rows.forEach(function (t) { if (t && t.symbol) m[t.symbol] = t; }); return { ex: "Binance", map: m }; })
        .catch(function (e) { return { ex: "Binance", err: String(e && e.message || e) }; }),
      fetchFirst(["https://api.bybit.com", "https://api.bytick.com"], "/v5/market/instruments-info?category=linear&limit=1000")
        .then(function (j) { if (j.retCode !== 0) throw new Error("Bybit retCode " + j.retCode);
          var m = {}; ((j.result && j.result.list) || []).forEach(function (t) {
            var mins = apiNum(t.fundingInterval); if (mins != null && mins > 0) m[t.symbol] = mins / 60; });
          if (!Object.keys(m).length) throw new Error("Bybit instruments empty");
          return { ex: "BybitInterval", map: m }; })
        .catch(function (e) { return { ex: "BybitInterval", err: String(e && e.message || e) }; }),
      fetchFirst(["https://fapi.binance.com", "https://www.binance.com"], "/fapi/v1/fundingInfo")
        .then(function (rows) { if (!Array.isArray(rows)) throw new Error("Binance fundingInfo not array");
          var m = {}; rows.forEach(function (t) { var h = apiNum(t.fundingIntervalHours);
            if (h != null && h > 0) m[t.symbol] = h; });
          return { ex: "BinanceInterval", map: m }; })
        .catch(function (e) { return { ex: "BinanceInterval", err: String(e && e.message || e) }; })
    ];
    if (needBitget) jobs.push(
      fetchFirst(["https://api.bitget.com"], "/api/v2/mix/market/tickers?productType=USDT-FUTURES")
        .then(function (j) { if (j.code !== "00000") throw new Error("Bitget code " + j.code);
          var m = {}; (j.data || []).forEach(function (t) { m[t.symbol] = t; }); return { ex: "Bitget", map: m }; })
        .catch(function (e) { return { ex: "Bitget", err: String(e && e.message || e) }; }),
      fetchFirst(["https://api.bitget.com"], "/api/v2/mix/market/contracts?productType=USDT-FUTURES")
        .then(function (j) { if (j.code !== "00000") throw new Error("Bitget code " + j.code);
          var m = {}; (j.data || []).forEach(function (t) { var h = apiNum(t.fundInterval);
            if (h != null && h > 0) m[t.symbol] = h; });
          if (!Object.keys(m).length) throw new Error("Bitget contracts empty");
          return { ex: "BitgetInterval", map: m }; })
        .catch(function (e) { return { ex: "BitgetInterval", err: String(e && e.message || e) }; }));
    if (needOkx) syms.forEach(function (sym) {
      jobs.push(fetchFirst(["https://www.okx.com", "https://openapi.okx.com"], "/api/v5/public/funding-rate?instId=" + encodeURIComponent(sym) + "-USDT-SWAP")
        .then(function (j) { if (j.code !== "0") throw new Error("OKX code " + j.code);
          var r = (j.data || [])[0] || {};
          return { ex: "OKX", sym: sym,
            funding: freshTs(r.ts, 15 * 60000)
              ? funding8h(apiNum(r.fundingRate), okxFundingIntervalHours(r)) : null }; })
        .catch(function (e) { return { ex: "OKX", sym: sym, err: String(e && e.message || e) }; }));
    });
    Promise.all(jobs).then(function (res) {
      var at = new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, hourCycle: "h23", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      var byEx = {}; res.forEach(function (r) { if (r.ex !== "OKX") byEx[r.ex] = r; });
      var lines = syms.map(function (sym) {
        var parts = [];
        var by = byEx.Bybit, bt = by && by.map && by.map[sym + "USDT"];
        var btInt = byEx.BybitInterval && byEx.BybitInterval.map
          ? byEx.BybitInterval.map[sym + "USDT"] : null;
        var btFunding = bt ? funding8h(apiNum(bt.fundingRate), btInt != null ? btInt : null) : null;
        var btOi = bt ? apiNum(bt.openInterestValue) : null;
        parts.push(bt && btFunding != null
          ? "Bybit 費率 " + (Number((btFunding * 100).toFixed(4)) === 0 ? "0.0000" : (btFunding * 100).toFixed(4)) + "%/8h · OI "
            + (btOi != null && btOi >= 0 ? "$" + Math.round(btOi).toLocaleString("zh-TW") : "缺失")
          : "Bybit 缺失（手機直連失敗或欄位異常" + (by && by.err ? "：" + errText(by.err) : "") + "）");
        var bn = byEx.Binance, nt = bn && bn.map && bn.map[sym + "USDT"];
        var ntInt = byEx.BinanceInterval && byEx.BinanceInterval.map
          ? (byEx.BinanceInterval.map[sym + "USDT"] != null ? byEx.BinanceInterval.map[sym + "USDT"] : 8) : null;
        var ntFunding = nt && freshTs(nt.time, 120000)
          ? funding8h(apiNum(nt.lastFundingRate), ntInt) : null;
        parts.push(ntFunding != null ? "Binance 費率 " + (Number((ntFunding * 100).toFixed(4)) === 0 ? "0.0000" : (ntFunding * 100).toFixed(4)) + "%/8h"
          : "Binance 缺失（手機直連失敗或欄位異常" + (bn && bn.err ? "：" + errText(bn.err) : "") + "）");
        if (needBitget) {
          var bg = byEx.Bitget, gt = bg && bg.map && bg.map[sym + "USDT"];
          var gtInt = byEx.BitgetInterval && byEx.BitgetInterval.map
            ? byEx.BitgetInterval.map[sym + "USDT"] : null;
          var gtFunding = gt && freshTs(gt.ts, 120000)
            ? funding8h(apiNum(gt.fundingRate), gtInt != null ? gtInt : null) : null;
          parts.push(gtFunding != null ? "Bitget 費率 " + (Number((gtFunding * 100).toFixed(4)) === 0 ? "0.0000" : (gtFunding * 100).toFixed(4)) + "%/8h"
            : "Bitget 缺失（手機直連失敗或欄位異常" + (bg && bg.err ? "：" + errText(bg.err) : "") + "）");
        }
        if (needOkx) {
          var ok = res.filter(function (r) { return r.ex === "OKX" && r.sym === sym; })[0];
          parts.push(ok && typeof ok.funding === "number" && Number.isFinite(ok.funding) ? "OKX 費率 " + (Number((ok.funding * 100).toFixed(4)) === 0 ? "0.0000" : (ok.funding * 100).toFixed(4)) + "%/8h"
            : "OKX 缺失（手機直連失敗" + (ok && ok.err ? "：" + errText(ok.err) : "") + "）");
        }
        return '<p class="pool-info"><b>' + esc(sym) + '</b> 手機直連補抓 ' + esc(at) + '：' + esc(parts.join(" · ")) + '</p>';
      });
      box.innerHTML = lines.join("");
    }).catch(function () {
      box.innerHTML = '<p class="pool-info">手機直連補抓失敗，衍生品欄位誠實標缺失 fail-closed，不用舊快照冒充。</p>';
    });
  }
  window.DHAltcoin = { _render: render, _funding8h: funding8h, _okxFundingIntervalHours: okxFundingIntervalHours };
  var tries = 0, lastLoadAt = 0, loading = false;
  function load() {
    if (loading) return; /* 回前景/定期/重試併發不重疊抓，防舊回應蓋新快照 */
    loading = true; lastLoadAt = Date.now();
    fetch("altcoin-context.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 1 || (d.status !== "ok" && d.status !== "partial")) throw new Error("altcoin contract"); tries = 0; render(d); })
      .catch(function () { renderFail(); if (++tries <= 10) (function(){var t=setTimeout(load,60000);if(t&&t.unref)t.unref();})(); })
      .finally(function () { loading = false; });
  }
  load();
  /* 成功後也要更新：PWA 隔天回前景/長開時舊快照年齡標籤與結論會冒充現況。
     回前景逾15分鐘或失敗面板即重抓；前景每15分鐘檢查一次（重試上限用完也能恢復）。 */
  document.addEventListener("visibilitychange", function () {
    var el = document.getElementById("altcoinDetails");
    if (!document.hidden && ((el && el.getAttribute && el.getAttribute("data-dh-fail") === "1")
        || Date.now() - lastLoadAt > 15 * 60000)) load();
  });
  if (typeof setInterval === "function")
    setInterval(function () { if (!document.hidden && Date.now() - lastLoadAt >= 15 * 60000) load(); }, 15 * 60000);
})();
