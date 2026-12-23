"use strict";
/* 山寨脈絡（後台 altcoin_context.mjs 每小時產生、隨約4小時排程推送）
   現貨/合約背離、板塊輪動、深度+假牆、市值結構、鏈上、事件日曆。
   只警告/降級，不加分、不放寬門檻；缺數據標示 fail-closed。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function render(d) {
    var anchor = document.getElementById("newsDetails");
    if (!anchor || document.getElementById("altcoinDetails")) return;
    var coins = d.coins || {};
    var bad = Object.keys(coins).filter(function (s) { return coins[s].level === "downgrade" || coins[s].level === "warning"; })
      .sort(function (a, b) { return (coins[b].level === "downgrade") - (coins[a].level === "downgrade"); });
    var ageMin = Math.max(0, Math.round((Date.now() - d.generatedAt) / 60000));
    /* 與守衛同窗：<=180新鮮；181-300偏舊仍否決；>300過期停用。
       4小時推送+產生/Pages延遲正常最舊約5小時，3小時窗會系統性失效。 */
    var stale = ageMin > 300, aging = !stale && ageMin > 180;
    var snapTime = d.generatedAt ? new Date(d.generatedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}) : "時間不明";
    var html = '<details class="panel liq-panel" id="altcoinDetails">'
      + '<summary>山寨脈絡 · 背離/板塊/深度/事件 <span class="liq-sum">'
      + bad.length + ' 幣警告 · 快照 ' + snapTime + '（' + ageMin + ' 分鐘前）' + (stale ? ' · ⚠已過期' : aging ? ' · 偏舊仍否決' : '') + '</span></summary><div>'
      + (stale ? '<p class="pool-info">⚠ 山寨脈絡快照已逾 5 小時過期：以下結論降級為背景參考，不用舊脈絡否決或背書訊號，等下次約4小時排程推送。</p>' : '')
      + (aging ? '<p class="pool-info">快照 ' + snapTime + ' 已 ' + ageMin + ' 分鐘（偏舊）：後台每小時產生但約4小時才推送，5小時窗內降級仍否決做多（假否決只漏訊號、不用舊脈絡背書）；逾5小時停用。警告（warning）只提醒不否決，降級（downgrade）才否決。</p>' : '<p class="pool-info">快照 ' + snapTime + '（' + ageMin + ' 分鐘前，5小時窗內）：降級才否決做多，警告只提醒。</p>')
      + '<p class="pool-info">' + esc(d.market && d.market.sectorConclusion) + '</p>'
      + '<p class="pool-info">' + esc(d.market && d.market.onchain && d.market.onchain.conclusion) + '</p>'
      + '<p class="pool-info">' + esc(d.market && d.market.eventConclusion) + '</p>'
      + '<p class="pool-info">' + esc(d.unlockNote) + '</p>'
      + '<p class="pool-info">' + esc(d.aggNote) + '</p>'
      + '<p class="pool-info">可交易四家 OKX／Binance／Bitget／Bybit：後端快照缺失或過期欄位（Bybit/Binance 後端地區封鎖為常態缺失）由手機直連官方公開網域補抓，標示來源與時間；直連失敗誠實標缺失 fail-closed，不用舊快照冒充即時。</p>'
      + '<div id="altcoinPhoneSupplement"><p class="pool-info">手機直連補抓中…</p></div>';
    bad.slice(0, 20).forEach(function (s) {
      var c = coins[s];
      html += '<p class="pool-info"><b>' + esc(s) + '</b> '
        + (c.level === "downgrade" ? "⛔降級" : "⚠警告") + '：' + esc(c.conclusion)
        + '<br>' + esc((c.reasons || []).join("；")) + '</p>';
    });
    if (!bad.length) html += '<p class="pool-info">目前掃描幣山寨脈絡無警告（仍以硬門檻訊號為準）。</p>';
    html += "</div></details>";
    anchor.insertAdjacentHTML("afterend", html);
    supplement(d, bad.slice(0, 5), ageMin);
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
  function supplement(d, syms, ageMin) {
    var box = document.getElementById("altcoinPhoneSupplement");
    if (!box) return;
    if (!syms.length) syms = ["BTC"];
    var src = d.sources || {};
    var needOkx = ageMin > 180 || src.okx_funding !== "ok";
    var needBitget = ageMin > 180 || src.bitget_tickers !== "ok";
    var jobs = [
      fetchFirst(["https://api.bybit.com", "https://api.bytick.com"], "/v5/market/tickers?category=linear")
        .then(function (j) { var m = {}; ((j.result && j.result.list) || []).forEach(function (t) { m[t.symbol] = t; }); return { ex: "Bybit", map: m }; })
        .catch(function (e) { return { ex: "Bybit", err: String(e && e.message || e) }; }),
      fetchFirst(["https://fapi.binance.com", "https://www.binance.com"], "/fapi/v1/premiumIndex")
        .then(function (rows) { var m = {}; (Array.isArray(rows) ? rows : [rows]).forEach(function (t) { m[t.symbol] = t; }); return { ex: "Binance", map: m }; })
        .catch(function (e) { return { ex: "Binance", err: String(e && e.message || e) }; })
    ];
    if (needBitget) jobs.push(
      fetchFirst(["https://api.bitget.com"], "/api/v2/mix/market/tickers?productType=USDT-FUTURES")
        .then(function (j) { var m = {}; (j.data || []).forEach(function (t) { m[t.symbol] = t; }); return { ex: "Bitget", map: m }; })
        .catch(function (e) { return { ex: "Bitget", err: String(e && e.message || e) }; }));
    if (needOkx) syms.forEach(function (sym) {
      jobs.push(fetchFirst(["https://www.okx.com", "https://openapi.okx.com"], "/api/v5/public/funding-rate?instId=" + sym + "-USDT-SWAP")
        .then(function (j) { return { ex: "OKX", sym: sym, funding: parseFloat(((j.data || [])[0] || {}).fundingRate) }; })
        .catch(function (e) { return { ex: "OKX", sym: sym, err: String(e && e.message || e) }; }));
    });
    Promise.all(jobs).then(function (res) {
      var at = new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      var byEx = {}; res.forEach(function (r) { if (r.ex !== "OKX") byEx[r.ex] = r; });
      var lines = syms.map(function (sym) {
        var parts = [];
        var by = byEx.Bybit, bt = by && by.map && by.map[sym + "USDT"];
        parts.push(bt ? "Bybit 費率 " + (parseFloat(bt.fundingRate) * 100).toFixed(4) + "%/8h · OI $" + Math.round(parseFloat(bt.openInterestValue) || 0).toLocaleString("en-US")
          : "Bybit 缺失（手機直連失敗" + (by && by.err ? "：" + by.err : "") + "）");
        var bn = byEx.Binance, nt = bn && bn.map && bn.map[sym + "USDT"];
        parts.push(nt ? "Binance 費率 " + (parseFloat(nt.lastFundingRate) * 100).toFixed(4) + "%/8h"
          : "Binance 缺失（手機直連失敗" + (bn && bn.err ? "：" + bn.err : "") + "）");
        if (needBitget) {
          var bg = byEx.Bitget, gt = bg && bg.map && bg.map[sym + "USDT"];
          parts.push(gt ? "Bitget 費率 " + (parseFloat(gt.fundingRate) * 100).toFixed(4) + "%/8h"
            : "Bitget 缺失（手機直連失敗" + (bg && bg.err ? "：" + bg.err : "") + "）");
        }
        if (needOkx) {
          var ok = res.filter(function (r) { return r.ex === "OKX" && r.sym === sym; })[0];
          parts.push(ok && isFinite(ok.funding) ? "OKX 費率 " + (ok.funding * 100).toFixed(4) + "%/8h"
            : "OKX 缺失（手機直連失敗" + (ok && ok.err ? "：" + ok.err : "") + "）");
        }
        return '<p class="pool-info"><b>' + esc(sym) + '</b> 手機直連補抓 ' + esc(at) + '：' + esc(parts.join(" · ")) + '</p>';
      });
      box.innerHTML = lines.join("");
    }).catch(function () {
      box.innerHTML = '<p class="pool-info">手機直連補抓失敗，衍生品欄位誠實標缺失 fail-closed，不用舊快照冒充。</p>';
    });
  }
  fetch("altcoin-context.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(render)
    .catch(function () { /* 快照未上線時不顯示，不造假 */ });
})();
