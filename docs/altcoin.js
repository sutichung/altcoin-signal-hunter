"use strict";
/* 山寨脈絡（後台 altcoin_context.mjs 每小時彙整免費公開數據）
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
    var stale = ageMin > 180;
    var html = '<details class="panel liq-panel" id="altcoinDetails">'
      + '<summary>山寨脈絡 · 背離/板塊/深度/事件 <span class="liq-sum">'
      + bad.length + ' 幣警告 · ' + ageMin + ' 分鐘前' + (stale ? ' · ⚠已過期' : '') + '</span></summary><div>'
      + (stale ? '<p class="pool-info">⚠ 山寨脈絡快照已逾 3 小時過期：以下結論降級為背景參考，不用舊脈絡否決或背書訊號，等每小時排程更新。</p>' : '')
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
  fetch("altcoin-context.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(render)
    .catch(function () { /* 快照未上線時不顯示，不造假 */ });
})();
