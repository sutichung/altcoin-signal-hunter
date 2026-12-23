"use strict";
/* 判斷脈絡面板：選擇權籌碼（CoinGlass 概念，Deribit 免費自算）
   + 主力/散戶流量（CryptoQuant 概念，OKX 官方公開資料自算）。
   兩者都只作風險脈絡：不產生合格訊號、不加分、不放寬門檻；
   快照過期就標示降級為背景，不用舊資料背書方向。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmtUsd(n) {
    if (n == null || !isFinite(n)) return "—";
    if (Math.abs(n) >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (Math.abs(n) >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    return "$" + Math.round(n).toLocaleString("en-US");
  }
  function snapTime(ts) {
    return ts ? new Date(ts).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "時間不明";
  }
  function expiryTaipei(ms) {
    return new Date(ms).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  }
  function optionsConclusion(a) {
    var big = (a.expiries || []).slice().sort(function (x, y) { return y.totalOi - x.totalOi; })[0];
    if (!big) return "資料缺失，fail-closed 不給結論。";
    var dist = big.maxPainDistPct;
    if (dist != null && Math.abs(dist) > 10) {
      return "等觸發現在不做（就選擇權脈絡而言）：最大到期 " + big.expiry + " 佔 OI " + big.sharePct
        + "%，Max Pain 距現價 " + dist + "%，遠超 5–10% 觀察區，多半是舊履約價/遠價外 Call 堆積，"
        + "不是價格會被拉過去的預測；到期結算（台北 " + expiryTaipei(big.expiryMs) + "）前後留意波動，不追價。";
    }
    return "觀察：最大到期 " + big.expiry + " Max Pain 距現價 " + dist
      + "%，在 5–10% 觀察區內或更近，到期（台北 " + expiryTaipei(big.expiryMs)
      + "）附近可能有結算磁吸/波動，仍須等主訊號合格才做。";
  }
  function renderOptions(d) {
    var anchor = document.getElementById("liqDetails");
    if (!anchor || document.getElementById("optionsDetails")) return;
    var ageH = Math.max(0, Math.round((Date.now() - d.generatedAt) / 3600e3));
    var stale = ageH > 12;
    var html = '<details class="panel liq-panel" id="optionsDetails">'
      + '<summary>選擇權籌碼 · 到期OI/Call-Put/Max Pain <span class="liq-sum">快照 ' + snapTime(d.generatedAt)
      + "（" + ageH + " 小時前）" + (stale ? " · ⚠偏舊只作背景" : "") + "</span></summary><div>"
      + '<p class="pool-info">' + esc(d.source) + "。" + esc(d.note) + "</p>";
    (d.assets || []).forEach(function (a) {
      html += '<p class="pool-info"><b>' + esc(a.currency) + "</b> 現價 " + esc(a.spot) + "</p>";
      (a.expiries || []).slice(0, 3).forEach(function (x) {
        html += '<p class="pool-info">到期 ' + esc(x.expiry) + "（台北 " + expiryTaipei(x.expiryMs) + "）OI "
          + esc(x.totalOi) + "（佔 " + esc(x.sharePct) + "% · 名義 " + fmtUsd(x.notionalUsd) + "）"
          + " · Call 佔 " + esc(x.callSharePct) + "% · Put/Call " + esc(x.putCall)
          + " · Max Pain <b>" + esc(x.maxPain) + "</b>（距現價 " + esc(x.maxPainDistPct) + "%）</p>";
      });
      html += '<div class="observe-note">' + esc(optionsConclusion(a)) + "</div>";
    });
    html += "</div></details>";
    anchor.insertAdjacentHTML("afterend", html);
  }
  function flowConclusion(a) {
    var spot = a.spotTaker24h && a.spotTaker24h.ratio;
    var swap = a.swapTaker24h && a.swapTaker24h.ratio;
    if (spot == null || swap == null) return "資料缺失，fail-closed 不給結論。";
    if (swap <= 0.93 && spot >= 0.97) return "等觸發現在不做：合約主動賣明顯強於現貨（合約帶跌、現貨未跟賣），先等主訊號與量價確認，不逆勢接。";
    if (spot >= 1.1 && swap >= 1.05) return "觀察偏多脈絡：現貨與合約主動買同步偏強，但仍須等主訊號合格（門檻+止損+TP）才做，不單靠流量追價。";
    if (spot <= 0.9 && swap <= 0.93) return "不做多：現貨與合約主動賣同步偏強，流量不支持逆勢做多，等賣壓衰竭與主訊號觸發。";
    return "觀察：現貨/合約主動買賣接近均衡或互相背離，流量不給方向，等主訊號觸發。";
  }
  function bucketLine(tape, label) {
    if (!tape) return "";
    var parts = Object.keys(tape.buckets || {}).map(function (k) {
      var b = tape.buckets[k];
      return b.label + " 佔" + b.sharePct + "%/失衡" + (b.imbalancePct == null ? "—" : b.imbalancePct + "%");
    });
    return label + "單均 $" + tape.avgOrderUsd + "（最近" + tape.trades + "筆/" + tape.spanSec + "秒抽樣，最大單 $"
      + tape.largestUsd.toLocaleString("en-US") + "）：" + parts.join(" · ");
  }
  function renderFlow(d) {
    var anchor = document.getElementById("optionsDetails") || document.getElementById("liqDetails");
    if (!anchor || document.getElementById("flowDetails")) return;
    var ageH = Math.max(0, Math.round((Date.now() - d.generatedAt) / 3600e3));
    var stale = ageH > 12;
    var html = '<details class="panel liq-panel" id="flowDetails">'
      + '<summary>主力/散戶流量 · 現貨vs合約主動買賣 <span class="liq-sum">快照 ' + snapTime(d.generatedAt)
      + "（" + ageH + " 小時前）" + (stale ? " · ⚠偏舊只作背景" : "") + "</span></summary><div>"
      + '<p class="pool-info">' + esc(d.source) + "。" + esc(d.note) + "</p>";
    (d.assets || []).forEach(function (a) {
      html += '<p class="pool-info"><b>' + esc(a.ccy) + "</b> 近24完整小時主動買賣比：現貨 <b>"
        + esc(a.spotTaker24h && a.spotTaker24h.ratio) + "</b>（失衡 " + esc(a.spotTaker24h && a.spotTaker24h.imbalancePct) + "%）"
        + " · 合約 <b>" + esc(a.swapTaker24h && a.swapTaker24h.ratio) + "</b>（失衡 "
        + esc(a.swapTaker24h && a.swapTaker24h.imbalancePct) + "%）</p>"
        + '<p class="pool-info">' + esc(bucketLine(a.spotTape, "現貨")) + "</p>"
        + '<p class="pool-info">' + esc(bucketLine(a.swapTape, "合約")) + "</p>"
        + '<div class="observe-note">' + esc(flowConclusion(a)) + "</div>";
    });
    html += "</div></details>";
    anchor.insertAdjacentHTML("afterend", html);
  }
  window.DHContext = { _optionsConclusion: optionsConclusion, _flowConclusion: flowConclusion };
  fetch("options-snapshot.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(renderOptions).catch(function () { /* 快照未上線不顯示，不造假 */ });
  fetch("flow-snapshot.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(renderFlow).catch(function () { /* 同上 */ });
})();
