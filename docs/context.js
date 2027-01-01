"use strict";
/* 判斷脈絡面板：選擇權籌碼（CoinGlass 概念，Deribit 免費自算）
   + 主力/散戶流量（CryptoQuant 概念，OKX 官方公開資料自算）。
   兩者都只作風險脈絡：不產生合格訊號、不加分、不放寬門檻；
   快照過期就標示降級為背景，不用舊資料背書方向。 */
(function () {
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtUsd(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    var a = Math.abs(v), s = v < 0 && a >= 0.5 ? "-" : "";
    var u = [[1e12,"T",2],[1e9,"B",2],[1e6,"M",1]];
    for (var i = 0; i < u.length; i++) {
      if (a >= u[i][0]) {
        var t = (a / u[i][0]).toFixed(u[i][2]);
        if (Number(t) >= 1000 && i > 0) return s + "$" + (a / u[i-1][0]).toFixed(u[i-1][2]) + u[i-1][1];
        return s + "$" + t + u[i][1];
      }
    }
    return s + "$" + Math.round(a).toLocaleString("zh-TW");
  }
  function fmtNum(v, d, lo, hi) { if (typeof v !== "number" || !Number.isFinite(v)
      || (lo != null && v < lo) || (hi != null && v > hi)) return "缺失";
    var t = v.toFixed(d == null ? 2 : d); return Number(t) === 0 ? (0).toFixed(d == null ? 2 : d) : t; }
  function fmtSig(n){if(typeof n!=="number"||!Number.isFinite(n))return "—";if(n===0)return "0";var s=n.toPrecision(6);
    if(/[eE]/.test(s)){var p=s.split(/[eE]/),m=p[0],e=parseInt(p[1],10),neg=m.charAt(0)==="-";
      if(neg)m=m.slice(1);var d=m.replace(".",""),dot=m.indexOf(".");
      var pos=(dot<0?m.length:dot)+e,out;
      if(pos<=0)out="0."+"0".repeat(-pos)+d;
      else if(pos>=d.length)out=d+"0".repeat(pos-d.length);
      else out=d.slice(0,pos)+"."+d.slice(pos);
      s=(neg?"-":"")+out;}
    if(s.indexOf(".")>=0)s=s.replace(/0+$/,"").replace(/\.$/,"");
    return s;}
  function snapTime(ts) {
    return typeof ts === "number" && Number.isFinite(ts) && ts > 0 && ts <= 8640000000000000 ? new Date(ts).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23" }) : "時間不明";
  }
  function expiryTaipei(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0 || ms > 8640000000000000) return "時間不明";
    return new Date(ms).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23" });
  }
  function optionsConclusion(a) {
    var expiries = (a && Array.isArray(a.expiries) ? a.expiries : []).filter(function (x) {
      return x && typeof x.totalOi==="number"&&Number.isFinite(x.totalOi)&&x.totalOi>0
        &&typeof x.expiryMs==="number"&&Number.isFinite(x.expiryMs)&&x.expiryMs>Date.now()
        &&x.expiryMs<=Date.now()+2*365*86400e3; /* 遠期異常值（秒/毫秒混淆）不當最大到期 */
    });
    var big = expiries.slice().sort(function (x, y) {
      return y.totalOi - x.totalOi || x.expiryMs - y.expiryMs; })[0]; /* 同 OI 以近到期定序，排列打亂結論不變 */
    if (!big) return "資料缺失/到期日已過，fail-closed 不給結論。";
    var dist = big.maxPainDistPct;
    if (typeof dist!=="number"||!Number.isFinite(dist)
        ||typeof big.sharePct!=="number"||!Number.isFinite(big.sharePct)
        ||big.sharePct<0||big.sharePct>100)
      return "選擇權 Max Pain/OI 佔比缺失或異常，fail-closed 不給結論。";
    if (dist != null && Math.abs(dist) > 10) {
      return "等觸發現在不做（就選擇權脈絡而言）：最大到期 "
        + (typeof big.expiry === "string" && big.expiry ? big.expiry : "不明") + " 佔 OI " + fmtNum(big.sharePct, 1)
        + "%，Max Pain 距現價 " + fmtNum(dist, 2) + "%，遠超 5–10% 觀察區，多半是舊履約價/遠價外 Call 堆積，"
        + "不是價格會被拉過去的預測；到期結算（台北 " + expiryTaipei(big.expiryMs) + "）前後留意波動，不追價。";
    }
    return "觀察：最大到期 " + (typeof big.expiry === "string" && big.expiry ? big.expiry : "不明")
      + " Max Pain 距現價 " + fmtNum(dist, 2)
      + "%，在 5–10% 觀察區內或更近，到期（台北 " + expiryTaipei(big.expiryMs)
      + "）附近可能有結算磁吸/波動，仍須等主訊號合格才做。";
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
  /* 無障礙二審：整面板取代保留焦點（共用 helper 在 push.js） */
  var swapPanel=(window.__dhA11y&&window.__dhA11y.swap)||function(e,h,f){
    var w=document.createElement("div");w.innerHTML=h;
    if(e&&e.replaceWith&&w.firstChild){var o=e.open,n=w.firstChild;e.replaceWith(n);
      if("open"in n)n.open=o;}
    else{if(e&&e.remove)e.remove();f();}};
  function placePanel(id, html, anchor) {
    var existing = document.getElementById(id);
    var wasOpen = !!(existing && existing.open);
    swapPanel(existing, html, function () {
      if (anchor) anchor.insertAdjacentHTML("afterend", html); });
    var el = document.getElementById(id); if (el) el.open = wasOpen;
  }
  function renderFail(id, title, anchorId, footer) {
    var anchor = document.getElementById(anchorId);
    var existing = document.getElementById(id);
    if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
      markRefreshFail(existing); return;
    }
    if (!anchor || existing) return;
    anchor.insertAdjacentHTML("afterend",
      '<details class="panel liq-panel count" id="' + id + '" data-dh-fail="1">'
      + "<summary>" + title + ' <span class="liq-sum">⚠快照暫缺</span></summary><div>'
      + '<p class="pool-info">快照讀不到（抓取失敗或格式異常），fail-closed 不顯示假資料、不作方向依據；背景自動重試，稍後切回或重開頁面也會重抓。</p>'
      + '<p class="pool-info">' + footer + "</p></div></details>");
  }
  function renderOptions(d) {
    var anchor = document.getElementById("liqDetails");
    if (!anchor && !document.getElementById("optionsDetails")) return;
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      renderFail("optionsDetails", "選擇權籌碼 · 到期 OI/Call-Put/Max Pain", "liqDetails",
        "選擇權籌碼僅供診斷：不加分、不放寬門檻、不保證獲利；選擇權買方到期可歸零。"); return;
    }
    var genOk = typeof d.generatedAt==="number"&&Number.isFinite(d.generatedAt)&&d.generatedAt>0&&d.generatedAt<=Date.now()+60000;
    var ageH = genOk ? Math.floor(Math.max(0, Date.now() - d.generatedAt) / 3600e3) : null;
    var staleMs = d.freshness && typeof d.freshness.staleAfterMs==="number"&&d.freshness.staleAfterMs>0&&d.freshness.staleAfterMs<=24*3600e3 ? d.freshness.staleAfterMs : 6*3600e3 /* 上限24h，壞值不讓快照永遠新鮮 */;
    var stale = !genOk || Date.now() - d.generatedAt > staleMs;
    var html = '<details class="panel liq-panel count" id="optionsDetails">'
      + '<summary>選擇權籌碼 · 到期 OI/Call-Put/Max Pain <span class="liq-sum">快照 ' + (genOk ? snapTime(d.generatedAt) : "時間不明")
      + "（" + (ageH == null ? "時間不明" : (ageH<1?"不到 1 小時前" : ageH + " 小時前")) + "）" + (stale ? " · ⚠偏舊只作背景" : "") + "</span></summary><div>"
      + '<p class="pool-info">' + esc(d.source || "來源缺失") + "。" + esc(d.note || "缺失") + "</p>";
    var optAssets = (Array.isArray(d.assets) ? d.assets : []).filter(function (a) { return a && typeof a === "object"; });
    if (!optAssets.length) html += '<p class="pool-info">選擇權資產資料缺失，fail-closed 不給結論。</p>';
    optAssets.forEach(function (a) {
      html += '<p class="pool-info"><b>' + esc(a.currency || "缺失") + "</b> 現價 " + (typeof a.spot === "number" && Number.isFinite(a.spot) && a.spot > 0 && a.spot <= 1e12 ? fmtSig(a.spot) : "缺失") + "</p>";
      (Array.isArray(a.expiries) ? a.expiries : []).filter(function (x) { return x && typeof x.expiryMs==="number" && Number.isFinite(x.expiryMs) && x.expiryMs > Date.now() && x.expiryMs <= Date.now()+2*365*86400e3; }).slice(0, 3).forEach(function (x) {
        html += '<p class="pool-info">到期 ' + esc(x.expiry || "缺失") + "（台北 " + expiryTaipei(x.expiryMs) + "）OI "
          + fmtNum(x.totalOi, 2, 0) + "（佔 " + fmtNum(x.sharePct, 1, 0, 100) + "% · 名義 " + fmtUsd(x.notionalUsd) + "）"
          + " · Call 佔 " + fmtNum(x.callSharePct, 1, 0, 100) + "% · Put/Call " + fmtNum(x.putCall, 2, 0, 1000)
          + " · Max Pain <b>" + (typeof x.maxPain === "number" && Number.isFinite(x.maxPain) && x.maxPain > 0 && x.maxPain <= 1e12 ? fmtSig(x.maxPain) : "缺失") + "</b>（距現價 " + fmtNum(x.maxPainDistPct, 2, -1000, 1000) + "%）</p>";
      });
      html += '<div class="observe-note">' + esc((stale ? "⚠偏舊只作背景：" : "") + optionsConclusion(a)) + "</div>";
    });
    html += '<p class="pool-info">選擇權籌碼僅供診斷：不加分、不放寬門檻、不保證獲利；選擇權買方到期可歸零。</p></div></details>';
    placePanel("optionsDetails", html, anchor);
  }
  function flowConclusion(a) {
    /* 賣量=0 時後端 ratio=null、imbalance=+100（極端買盤）；買量=0 ratio=0、imbalance=-100。
       與後端 verdict 同步，不再把極端情境誤判資料缺失。 */
    function eff(t) {
      if (!t || typeof t !== "object") return null;
      if (typeof t.ratio === "number" && Number.isFinite(t.ratio) && t.ratio >= 0) return t.ratio;
      if (t.ratio == null && t.imbalancePct === 100) return Infinity;
      return null;
    }
    var spot = eff(a && a.spotTaker24h), swap = eff(a && a.swapTaker24h);
    if (spot == null || swap == null)
      return "資料缺失/異常，fail-closed 不給結論。";
    if (swap <= 0.93 && spot >= 0.97) return "等觸發現在不做：合約主動賣明顯強於現貨（合約帶跌、現貨未跟賣），先等主訊號與量價確認，不逆勢接。";
    if (spot >= 1.1 && swap >= 1.05) return "觀察偏多脈絡：現貨與合約主動買同步偏強，但仍須等主訊號合格（門檻+止損+TP）才做，不單靠流量追價。";
    if (spot <= 0.9 && swap <= 0.93) return "不做多：現貨與合約主動賣同步偏強，流量不支持逆勢做多，等賣壓衰竭與主訊號觸發。";
    return "觀察：現貨/合約主動買賣接近均衡或互相背離，流量不給方向，等主訊號觸發。";
  }
  function bucketLine(tape, label) {
    if (!tape || typeof tape.avgOrderUsd!=="number" || !Number.isFinite(tape.avgOrderUsd) || tape.avgOrderUsd < 0) return label + "分桶資料缺失。";
    var parts = Object.keys(tape.buckets || {}).map(function (k) {
      var b = tape.buckets[k] || {};
      var sh = typeof b.sharePct==="number"&&Number.isFinite(b.sharePct)&&b.sharePct>=0&&b.sharePct<=100 ? b.sharePct : null;
      var im = typeof b.imbalancePct==="number"&&Number.isFinite(b.imbalancePct)&&b.imbalancePct>=-100&&b.imbalancePct<=100 ? b.imbalancePct : null;
      return (typeof b.label === "string" && b.label ? b.label : k) + " 佔" + (sh == null ? "缺失" : fmtNum(sh, 1)) + "%/失衡" + (im == null ? "—" : fmtNum(im, 1) + "%");
    });
    return label + "單均 " + fmtUsd(tape.avgOrderUsd) + "（最近" + (Number.isInteger(tape.trades) ? tape.trades : "缺失") + "筆/" + (typeof tape.spanSec === "number" && Number.isFinite(tape.spanSec) ? fmtNum(tape.spanSec, 0) : "缺失") + "秒抽樣，最大單 "
      + fmtUsd(tape.largestUsd) + "）：" + parts.join(" · ");
  }
  function renderFlow(d) {
    var anchor = document.getElementById("optionsDetails") || document.getElementById("liqDetails");
    if (!anchor && !document.getElementById("flowDetails")) return;
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      renderFail("flowDetails", "主動買賣流量（OKX 代理，非全市場主力/散戶）· 現貨 vs 合約",
        document.getElementById("optionsDetails") ? "optionsDetails" : "liqDetails",
        "流量僅供診斷：不加分、不放寬門檻、不保證獲利。"); return;
    }
    var genOk = typeof d.generatedAt==="number"&&Number.isFinite(d.generatedAt)&&d.generatedAt>0&&d.generatedAt<=Date.now()+60000;
    var ageH = genOk ? Math.floor(Math.max(0, Date.now() - d.generatedAt) / 3600e3) : null;
    var staleMs = d.freshness && typeof d.freshness.staleAfterMs==="number"&&d.freshness.staleAfterMs>0&&d.freshness.staleAfterMs<=24*3600e3 ? d.freshness.staleAfterMs : 6*3600e3 /* 上限24h，壞值不讓快照永遠新鮮 */;
    var stale = !genOk || Date.now() - d.generatedAt > staleMs;
    var html = '<details class="panel liq-panel count" id="flowDetails">'
      + '<summary>主動買賣流量（OKX 代理，非全市場主力/散戶）· 現貨 vs 合約 <span class="liq-sum">快照 ' + (genOk ? snapTime(d.generatedAt) : "時間不明")
      + "（" + (ageH == null ? "時間不明" : (ageH<1?"不到 1 小時前" : ageH + " 小時前")) + "）" + (stale ? " · ⚠偏舊只作背景" : "") + "</span></summary><div>"
      + '<p class="pool-info">' + esc(d.source || "來源缺失") + "。" + esc(d.note || "缺失") + "</p>";
    var flowAssets = (Array.isArray(d.assets) ? d.assets : []).filter(function (a) { return a && typeof a === "object"; });
    if (!flowAssets.length) html += '<p class="pool-info">流量資產資料缺失，fail-closed 不給結論。</p>';
    flowAssets.forEach(function (a) {
      html += '<p class="pool-info"><b>' + esc(a.ccy || "缺失") + "</b> 近 24 完整小時主動買賣比：現貨 <b>"
        + fmtNum(a.spotTaker24h && a.spotTaker24h.ratio, 2, 0, 1000) + "</b>（失衡 " + fmtNum(a.spotTaker24h && a.spotTaker24h.imbalancePct, 1, -100, 100) + "%）"
        + " · 合約 <b>" + fmtNum(a.swapTaker24h && a.swapTaker24h.ratio, 2, 0, 1000) + "</b>（失衡 "
        + fmtNum(a.swapTaker24h && a.swapTaker24h.imbalancePct, 1, -100, 100) + "%）</p>"
        + '<p class="pool-info">' + esc(bucketLine(a.spotTape, "現貨")) + "</p>"
        + '<p class="pool-info">' + esc(bucketLine(a.swapTape, "合約")) + "</p>"
        + '<div class="observe-note">' + esc((stale ? "⚠偏舊只作背景：" : "") + flowConclusion(a)) + "</div>";
    });
    html += '<p class="pool-info">流量僅供診斷：不加分、不放寬門檻、不保證獲利。</p></div></details>';
    placePanel("flowDetails", html, anchor);
  }
  window.DHContext = { _optionsConclusion: optionsConclusion, _flowConclusion: flowConclusion, _renderOptions: renderOptions, _renderFlow: renderFlow };
  var optTries = 0, flowTries = 0, optAt = 0, flowAt = 0, optLoading = false, flowLoading = false;
  function loadOptions() {
    if (optLoading) return; optLoading = true; optAt = Date.now();
    fetch("options-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 2 || (d.status !== "ok" && d.status !== "partial")) throw new Error("options contract"); optTries = 0; renderOptions(d); })
      .catch(function () {
        renderFail("optionsDetails", "選擇權籌碼 · 到期 OI/Call-Put/Max Pain", "liqDetails",
          "選擇權籌碼僅供診斷：不加分、不放寬門檻、不保證獲利；選擇權買方到期可歸零。");
        if (++optTries <= 10) (function(){var t=setTimeout(loadOptions,60000);if(t&&t.unref)t.unref();})();
      })
      .finally(function () { optLoading = false; });
  }
  function loadFlow() {
    if (flowLoading) return; flowLoading = true; flowAt = Date.now();
    fetch("flow-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 2 || (d.status !== "ok" && d.status !== "partial")) throw new Error("flow contract"); flowTries = 0; renderFlow(d); })
      .catch(function () {
        renderFail("flowDetails", "主動買賣流量（OKX 代理，非全市場主力/散戶）· 現貨 vs 合約",
          document.getElementById("optionsDetails") ? "optionsDetails" : "liqDetails",
          "流量僅供診斷：不加分、不放寬門檻、不保證獲利。");
        if (++flowTries <= 10) (function(){var t=setTimeout(loadFlow,60000);if(t&&t.unref)t.unref();})();
      })
      .finally(function () { flowLoading = false; });
  }
  loadOptions(); loadFlow();
  /* 成功後也要更新（同其他快照面板）：回前景逾15分鐘/失敗即重抓，前景定期檢查 */
  function refreshStale() {
    if (document.hidden) return;
    [["optionsDetails", loadOptions, optAt], ["flowDetails", loadFlow, flowAt]].forEach(function (p) {
      var el = document.getElementById(p[0]);
      if ((el && el.getAttribute && el.getAttribute("data-dh-fail") === "1")
          || Date.now() - p[2] > 15 * 60000) p[1]();
    });
  }
  document.addEventListener("visibilitychange", refreshStale);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="options-snapshot.json"){loadOptions();}});
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="flow-snapshot.json"){loadFlow();}});
  if (typeof setInterval === "function") setInterval(refreshStale, 15 * 60000);
})();
