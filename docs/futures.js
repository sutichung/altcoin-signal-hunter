"use strict";
/* 股市期貨與選擇權多空面板：讀 futures-snapshot.json（期交所官方+Yahoo）。
   多空都要：每檔給多空比例、做多/做空各自觸發/進場區/止損/失效；
   TXO 給 Call/Put OI 判讀；美股選擇權鏈無免費源誠實標缺口。 */
(function () {
  var loadedAt = 0;
  function el(id) { return document.getElementById(id); }
  function esc(s){return (typeof s==="string"?s:typeof s==="number"&&Number.isFinite(s)?String(s):"").replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function fmt(n) { if (typeof n !== "number" || !isFinite(n)) return "—";
    if (n !== 0 && Math.abs(n) < 0.01) return fmtSig(n);
    var t = n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
    return /^-0(\.0*)?$/.test(t) ? "0" : t; }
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
  function fin(n) { return typeof n === "number" && isFinite(n) ? n : null; }
  function planOk(plan) {
    return plan && Array.isArray(plan.entryZone) && plan.entryZone.length >= 2
      && [plan.entryZone[0], plan.entryZone[1], plan.stop, plan.target]
        .every(function (v) { return fin(v) != null && v > 0; })
      && plan.entryZone[0] <= plan.entryZone[1];
  }
  function planHtml(title, plan, cls, triggered) {
    if (!planOk(plan)) return "";
    var isLong = cls.indexOf("long") >= 0;
    if (isLong && !(plan.stop < plan.entryZone[0] && plan.target > plan.entryZone[1])) return "";
    if (!isLong && !(plan.stop > plan.entryZone[1] && plan.target < plan.entryZone[0])) return "";
    return '<div class="fut-plan ' + cls + '"><strong>' + title + (triggered ? "" : "（觸發計畫，未觸發不進場）") + '</strong>' +
      '<div>觸發：' + esc(plan.trigger || "缺失") + '</div>' +
      '<div class="mono">進場區 ' + fmt(plan.entryZone[0]) + '–' + fmt(plan.entryZone[1]) +
      ' · 止損 ' + fmt(plan.stop) + ' · 目標 ' + fmt(plan.target) + '</div>' +
      '<div>' + esc(plan.invalid || "缺失") + '</div></div>';
  }
  function effectiveVerdict(x, stale) {
    if (!x || typeof x !== "object") return "等觸發現在不做（資料異常）";
    var scoreOk = fin(x.score) != null && x.score >= -100 && x.score <= 100;
    var shareOk = fin(x.longSharePct) != null && fin(x.shortSharePct) != null
      && x.longSharePct >= 0 && x.longSharePct <= 100
      && x.shortSharePct >= 0 && x.shortSharePct <= 100
      && Math.abs(x.longSharePct + x.shortSharePct - 100) <= 1;
    var plansOk = planOk(x.longPlan) && planOk(x.shortPlan)
      && x.longPlan.stop < x.longPlan.entryZone[0] && x.longPlan.target > x.longPlan.entryZone[1]
      && x.shortPlan.stop > x.shortPlan.entryZone[1] && x.shortPlan.target < x.shortPlan.entryZone[0];
    var sideOk = scoreOk && ((x.score >= 35 && x.side === "做多") || (x.score <= -35 && x.side === "做空"));
    var verdict = ["可做單機會", "等觸發現在不做", "不做"].indexOf(x.verdict) >= 0
      ? x.verdict : "等觸發現在不做（資料異常）";
    /* TX 為期交所日資料（延遲）：封頂等觸發，永不給可做單機會（硬規則，只收緊） */
    var txDaily = /台指期|\bTX\b/.test(String(x.name || "")) || !!(x.extra && x.extra.date);
    if (verdict === "可做單機會" && txDaily)
      verdict = "等觸發現在不做（TX日資料延遲封頂）";
    /* 現價異常/不在進場區不得可做單（與後端 inZone 同口徑：損壞快照
       把現價與計畫價位拆開時，卡片不得還掛可做單+舊計畫價） */
    var priceOk = fin(x.price) != null && x.price > 0 && x.price <= 1e9;
    var plan = x.side === "做空" ? x.shortPlan : x.longPlan;
    var inZone = priceOk && planOk(plan)
      && x.price >= plan.entryZone[0] && x.price <= plan.entryZone[1];
    if (verdict === "可做單機會" && (stale || !scoreOk || Math.abs(x.score) < 50 || !shareOk || !plansOk || !sideOk || !inZone))
      verdict = stale ? "等觸發現在不做（快照偏舊）" : "等觸發現在不做（資料異常）";
    return verdict;
  }
  function card(x, stale) {
    if (!x || typeof x !== "object") return "";
    var scoreOk = fin(x.score) != null && x.score >= -100 && x.score <= 100;
    var shareOk = fin(x.longSharePct) != null && fin(x.shortSharePct) != null
      && x.longSharePct >= 0 && x.longSharePct <= 100
      && x.shortSharePct >= 0 && x.shortSharePct <= 100
      && Math.abs(x.longSharePct + x.shortSharePct - 100) <= 1;
    var verdict = effectiveVerdict(x, stale);
    var vCls = verdict === "可做單機會" ? (x.side === "做空" ? "tag-short" : "tag-long") : "tag-neutral";
    var bar = !shareOk ? "" :
      '<div class="fut-bar" role="img" aria-label="多空比例 多' + x.longSharePct.toFixed(1) + '% 空' + x.shortSharePct.toFixed(1) + '%">' +
      '<span class="fut-long" style="width:' + x.longSharePct.toFixed(1) + '%"></span>' +
      '<span class="fut-short" style="width:' + x.shortSharePct.toFixed(1) + '%"></span></div>' +
      '<div class="sig-meta mono">多 ' + x.longSharePct.toFixed(1) + '% / 空 ' + x.shortSharePct.toFixed(1) + '% · ' + esc(x.direction || "缺失") +
      (scoreOk ? ' · 分數 ' + (Math.trunc(x.score * 10) / 10) : '') + '</div>'; /* 分數截斷1位不假裝過門檻 */
    var extra = "";
    if (x.extra && !(fin(x.extra.openInterest) != null && x.extra.openInterest >= 0))
      x.extra = Object.assign({}, x.extra, { openInterest: null }); /* 負/異常未平倉不顯示 */
    if (x.extra && (x.extra.basisVsTwii != null || x.extra.date || x.extra.openInterest != null))
      extra = '<div class="sig-meta mono">' + (fin(x.extra.basisVsTwii) != null && Math.abs(x.extra.basisVsTwii) <= 1e6
        ? '基差 ' + fmt(x.extra.basisVsTwii) + '（' + esc(x.extra.basisNote || "") + '）· '
        : esc(x.extra.basisNote || "") + ' · ') + '未平倉 ' + fmt(x.extra.openInterest) + ' 口' +
        (x.extra.date ? ' · 期交所日資料 ' + esc(x.extra.date) : '') + '</div>';
    var priceOk = fin(x.price) != null && x.price > 0 && x.price <= 1e9;
    var chgOk = fin(x.changePct) != null && x.changePct >= -100 && x.changePct <= 100;
    var rsiOk = fin(x.rsi) != null && x.rsi >= 0 && x.rsi <= 100;
    var sub = shareOk ? '多 ' + x.longSharePct.toFixed(1) + '% / 空 ' + x.shortSharePct.toFixed(1) + '% · ' + esc(x.direction || "缺失") + (scoreOk ? ' · 分數 ' + (Math.trunc(x.score * 10) / 10) : '')
      : esc((Array.isArray(x.reasons) ? x.reasons.filter(function (r) { return typeof r === "string"; }) : []).join("；") || "資料不足，只觀察");
    return '<details class="card sig-row signal-card fut-card"><summary class="sig-head">' +
      '<span class="sig-l1"><h3 class="sym sig-symbol" style="margin:0">' + esc(x.name || "缺失") + '</h3>' +
      '<span class="sig-status tag ' + vCls + '">' + esc(verdict) + (verdict === "可做單機會" ? '·' + esc(x.side || "缺失") : '') + '</span>' +
      '<span class="price mono">' + (priceOk ? fmt(x.price) : "缺失") + '</span>' +
      '<span class="chg mono ' + (chgOk ? (x.changePct >= 0 ? "up" : "down") : "") + '">' + (chgOk ? (Number(x.changePct.toFixed(2)) === 0 ? "0.00" : (x.changePct >= 0 ? "+" : "") + x.changePct.toFixed(2)) + '%' : '—') + '</span></span>' +
      '<span class="sig-l2 mono">' + sub + '</span></summary><div class="sig-detail"><div class="sig-left">' +
      '<div class="sig-meta mono">' + (stale ? '快照價 ' : '現價 ') + (priceOk ? fmt(x.price) : "缺失") + (chgOk ? '（' + (Number(x.changePct.toFixed(2)) === 0 ? "0.00" : (x.changePct >= 0 ? "+" : "") + x.changePct.toFixed(2)) + '%）' : '') +
      (rsiOk ? ' · RSI ' + fmt(x.rsi) : '') + '</div>' + bar + extra +
      '<div class="sig-meta">' + esc((Array.isArray(x.reasons) ? x.reasons.filter(function (r) { return typeof r === "string"; }) : []).join("；")) + '</div>' +
      (stale ? '<div class="sig-meta">快照偏舊：多空計畫價位不顯示，等新快照再下結論。</div>'
        : verdict === "不做" ? '<div class="sig-meta">結論不做：不顯示進場計畫價位，等觸發條件成立再評估。</div>'
        : planHtml("做多計畫", x.longPlan, "fut-plan-long", verdict === "可做單機會" && x.side === "做多") +
          planHtml("做空計畫", x.shortPlan, "fut-plan-short", verdict === "可做單機會" && x.side === "做空")) +
      '</div></div></details>';
  }
  function render(d) {
    var box = el("futMeta"); if (!box) return;
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      box.innerHTML = '<div class="reco-empty">期貨選擇權快照格式異常，fail-closed 不給價位；稍後重開此分頁重試。</div>';
      return;
    }
    var staleMs = fin(d.freshness && d.freshness.staleAfterMs) > 0
        && d.freshness.staleAfterMs <= 24 * 3600e3
      ? d.freshness.staleAfterMs : 6 * 3600e3; /* 上限24h，壞值不讓快照永遠新鮮 */
    var generatedAt = fin(d.generatedAt);
    var ageMs = generatedAt != null && generatedAt > 0 ? Date.now() - generatedAt : null;
    var stale = ageMs == null || ageMs < -60000 || ageMs > staleMs; /* 未來容忍與全站一致 60 秒 */
    var genTxt = generatedAt != null && generatedAt > 0 && generatedAt <= 8640000000000000 ? new Date(generatedAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, hourCycle: "h23" }) : "時間缺失";
    var txCapped = (Array.isArray(d.instruments) ? d.instruments : []).some(function (x) {
      return x && x.verdict === "可做單機會" && (/台指期|\bTX\b/.test(String(x.name || "")) || (x.extra && x.extra.date)); });
    /* 摘要不得與卡片判定不一致：快照 verdict 字串宣稱可做單、但每張卡
       都被前端檢查降級時，摘要改降級文案，不透傳假合格（混沌/損壞快照）。 */
    var anyQualified = (Array.isArray(d.instruments) ? d.instruments : [])
      .some(function (x) { return effectiveVerdict(x, stale) === "可做單機會"; });
    var summary = stale
      ? "期貨快照偏舊/時間異常：可做單機會已降為等觸發現在不做，等新快照再下結論。"
      : txCapped ? "期貨多空：TX 為期交所日資料（延遲），封頂等觸發現在不做、不給可做單機會；其餘標的見各卡結論。"
      : (!anyQualified && typeof d.verdict === "string" && d.verdict.indexOf("可做單機會") >= 0)
        ? "期貨多空：快照摘要與各卡檢查不一致，可做單機會已降為等觸發現在不做，以各卡結論為準、等新快照再下結論。"
      : (typeof d.verdict === "string" ? d.verdict : "");
    var html = '<div class="summary-strip"><span>' + esc(summary) + '</span></div>';
    html += '<div class="sig-meta">快照更新：' + esc(genTxt) + '（台北）' +
      (d.status === "partial" ? ' · 部分來源失敗，缺口已標示' : '') + '</div>';
    if (stale) html += '<div class="sig-meta">快照偏舊' + (ageMs != null && ageMs >= 0 ? '（' + (ageMs / 3600e3).toFixed(1) + ' 小時）' : '（時間異常）') +
      '，合格結論已降為等觸發，價位只供參考、等新快照再下結論。</div>';
    html += '<div class="signal-list">' + (Array.isArray(d.instruments) ? d.instruments : []).map(function (x) { return card(x, stale); }).join("") + '</div>';
    if (d.txo && typeof d.txo === "object") {
      var t = d.txo;
      var txoOk = fin(t.callOi) != null && t.callOi >= 0 && fin(t.putOi) != null && t.putOi >= 0
        && fin(t.maxPain) != null && t.maxPain > 0
        && (fin(t.putCallOiRatio) == null || (t.callOi > 0
          && Math.abs(t.putCallOiRatio - t.putOi / t.callOi) <= 0.02 + 0.02 * (t.putOi / t.callOi)));
      if (!txoOk) {
        html += '<details class="card sig-row signal-card fut-card"><summary class="sig-head">'
          + '<span class="sig-l1"><h3 class="sym sig-symbol" style="margin:0">台指選擇權 TXO</h3>'
          + '<span class="sig-status muted-txt">不做</span><span class="price mono">—</span><span class="chg mono">—</span></span>'
          + '<span class="sig-l2">TXO 資料異常，fail-closed 不給判讀</span></summary>'
          + '<div class="sig-detail"><div class="sig-meta">TXO 資料異常（OI/Max Pain/P-C 不一致），fail-closed 不給判讀。</div></div></details>';
      } else
      html += '<details class="card sig-row signal-card fut-card"><summary class="sig-head">' +
        '<span class="sig-l1"><h3 class="sym sig-symbol" style="margin:0">台指選擇權 TXO ' + esc(t.month || "缺失") + '</h3>' +
        '<span class="sig-status tag tag-neutral">' + esc(stale ? "等觸發現在不做（快照偏舊）" : (["等觸發現在不做", "不做"].indexOf(t.verdict) >= 0 ? t.verdict : "等觸發現在不做（TXO日資料封頂）")) + '</span>' +
        '<span class="price mono">' + fmt(t.maxPain) + '</span><span class="chg mono">' + fmt(t.putCallOiRatio) + '</span></span>' +
        '<span class="sig-l2 mono">Call OI ' + fmt(t.callOi) + ' · Put OI ' + fmt(t.putOi) + ' · ' + esc(t.callPutBias || "缺失") + '</span></summary><div class="sig-detail"><div class="sig-left">' +
        '<div class="sig-meta mono">Call OI ' + fmt(t.callOi) + ' 口 · Put OI ' + fmt(t.putOi) + ' 口' +
        ' · P/C OI ' + fmt(t.putCallOiRatio) + '</div>' +
        '<div class="sig-meta mono">Max Pain ' + fmt(t.maxPain) + '（距' + (stale ? '快照價' : '現價') + ' ' + (fin(t.maxPainDistPct) == null ? "—" : fmt(t.maxPainDistPct) + "%") + '）' +
        (t.callWall ? ' · Call 牆 ' + fmt(t.callWall.strike) : '') + (t.putWall ? ' · Put 牆 ' + fmt(t.putWall.strike) : '') + '</div>' +
        '<div class="sig-meta">' + esc(t.callPutBias || "缺失") + '</div>' +
        '<div class="sig-meta">' + esc(t.note || "缺失") + '</div></div></div></details>';
    }
    if (d.putCallRatio && fin(d.putCallRatio.putCallVolumeRatioPct) != null
        && d.putCallRatio.putCallVolumeRatioPct >= 0)
      html += '<div class="sig-meta mono">期交所 Put/Call：量比 ' + fmt(d.putCallRatio.putCallVolumeRatioPct) + '% · OI 比 ' +
        (fin(d.putCallRatio.putCallOiRatioPct) == null ? "—" : fmt(d.putCallRatio.putCallOiRatioPct) + '%') +
        '（' + esc(d.putCallRatio.date || "缺失") + '）</div>';
    if (d.usOptionsBias && typeof d.usOptionsBias === "object"
        && (fin(d.usOptionsBias.vix) == null || d.usOptionsBias.vix >= 0))
      html += '<details class="card sig-row signal-card fut-card"><summary class="sig-head">' +
        '<span class="sig-l1"><h3 class="sym sig-symbol" style="margin:0">美股選擇權 Call/Put 偏向</h3>' +
        '<span class="sig-status muted-txt">等觸發</span><span class="price mono">' + fmt(d.usOptionsBias.vix) + '</span><span class="chg mono">VIX</span></span>' +
        '<span class="sig-l2">' + esc(d.usOptionsBias.bias || "缺失") + '</span></summary><div class="sig-detail">' +
        '<div class="sig-meta mono">VIX ' + fmt(d.usOptionsBias.vix) + ' · ' + esc(d.usOptionsBias.bias || "缺失") + '</div>' +
        '<div class="sig-meta">' + esc(d.usOptionsBias.gap || "缺失") + '</div></div></details>';
    html += '<div class="sig-meta">來源：' + esc(d.source || "來源缺失") + '。診斷分析非投資建議、不保證獲利；期貨槓桿可能損失全部本金甚至追繳，選擇權買方到期可歸零、賣方損失可能遠超權利金。</div>';
    box.innerHTML = html;
  }
  window.DHFutures = { _render: render };
  /* 回前景/長開停在期貨頁：逾15分鐘重抓，否則舊卡「可做單機會+現價」會掛著變舊 */
  function refreshIfVisible() {
    var v = el("futView");
    if (!document.hidden && v && !v.hidden && window.scanFutures) window.scanFutures();
  }
  if(document.addEventListener)document.addEventListener("visibilitychange", refreshIfVisible);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="futures-snapshot.json"){loadedAt=0;if(window.scanFutures)window.scanFutures();}});
  if (typeof setInterval === "function") setInterval(refreshIfVisible, 15 * 60000);
  window.scanFutures = function () {
    if (loadedAt && loadedAt <= Date.now() + 60000 && Date.now() - loadedAt < 15 * 60e3) return;
    loadedAt = Date.now();
    var box = el("futMeta"); if (!box) return;
    fetch("futures-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 1 || (d.status !== "ok" && d.status !== "partial")) throw new Error("futures contract"); render(d); })
      .catch(function () {
        loadedAt = 0;
        box.innerHTML = '<div class="reco-empty">⚠ 期貨選擇權快照讀不到（抓取失敗或格式異常），fail-closed 不造假價位、不給可做單機會；稍後重開此分頁或回前景自動重試。</div>';
      });
  };
})();
