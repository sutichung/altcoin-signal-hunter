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
      + '<p class="pool-info">' + esc(d.aggNote) + '</p>';
    bad.slice(0, 20).forEach(function (s) {
      var c = coins[s];
      html += '<p class="pool-info"><b>' + esc(s) + '</b> '
        + (c.level === "downgrade" ? "⛔降級" : "⚠警告") + '：' + esc(c.conclusion)
        + '<br>' + esc((c.reasons || []).join("；")) + '</p>';
    });
    if (!bad.length) html += '<p class="pool-info">目前掃描幣山寨脈絡無警告（仍以硬門檻訊號為準）。</p>';
    html += "</div></details>";
    anchor.insertAdjacentHTML("afterend", html);
  }
  fetch("altcoin-context.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(render)
    .catch(function () { /* 快照未上線時不顯示，不造假 */ });
})();
