"use strict";
/* 股市期貨與選擇權多空面板：讀 futures-snapshot.json（期交所官方+Yahoo）。
   多空都要：每檔給多空比例、做多/做空各自觸發/進場區/止損/失效；
   TXO 給 Call/Put OI 判讀；美股選擇權鏈無免費源誠實標缺口。 */
(function () {
  var loaded = false;
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt(n) { return n == null || !isFinite(n) ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function planHtml(title, plan, cls) {
    if (!plan) return "";
    return '<div class="fut-plan ' + cls + '"><strong>' + title + '</strong>' +
      '<div>觸發：' + esc(plan.trigger) + '</div>' +
      '<div class="mono">進場區 ' + fmt(plan.entryZone[0]) + '–' + fmt(plan.entryZone[1]) +
      ' · 止損 ' + fmt(plan.stop) + ' · 目標 ' + fmt(plan.target) + '</div>' +
      '<div>' + esc(plan.invalid) + '</div></div>';
  }
  function card(x) {
    var vCls = x.verdict === "可做單機會" ? (x.side === "做空" ? "tag-short" : "tag-long") : "tag-neutral";
    var bar = x.longSharePct == null ? "" :
      '<div class="fut-bar" role="img" aria-label="多空比例 多' + x.longSharePct + '% 空' + x.shortSharePct + '%">' +
      '<span class="fut-long" style="width:' + x.longSharePct + '%"></span>' +
      '<span class="fut-short" style="width:' + x.shortSharePct + '%"></span></div>' +
      '<div class="sig-meta">多 ' + x.longSharePct + '% / 空 ' + x.shortSharePct + '% · ' + esc(x.direction) +
      (x.score != null ? ' · 分數 ' + x.score : '') + '</div>';
    var extra = "";
    if (x.extra && x.extra.basisVsTwii != null)
      extra = '<div class="sig-meta">基差 ' + fmt(x.extra.basisVsTwii) + '（' + esc(x.extra.basisNote || "") + '）· 未平倉 ' + fmt(x.extra.openInterest) + '</div>';
    return '<article class="signal-card fut-card"><div class="sig-left">' +
      '<div class="sig-symbol">' + esc(x.name) + ' <span class="tag ' + vCls + '">' + esc(x.verdict) +
      (x.verdict === "可做單機會" ? '·' + esc(x.side) : '') + '</span></div>' +
      '<div class="sig-meta mono">現價 ' + fmt(x.price) + (x.changePct != null ? '（' + (x.changePct >= 0 ? "+" : "") + x.changePct + '%）' : '') +
      (x.rsi != null ? ' · RSI ' + x.rsi : '') + '</div>' + bar + extra +
      '<div class="sig-meta">' + esc((x.reasons || []).join("；")) + '</div>' +
      planHtml("做多計畫", x.longPlan, "fut-plan-long") +
      planHtml("做空計畫", x.shortPlan, "fut-plan-short") +
      '</div></article>';
  }
  function render(d) {
    var box = el("futMeta"); if (!box) return;
    var ageH = d.generatedAt ? (Date.now() - d.generatedAt) / 3600e3 : null;
    var stale = ageH != null && ageH > 12;
    var html = '<div class="summary-strip"><span>' + esc(d.verdict || "") + '</span></div>';
    if (stale) html += '<div class="sig-meta">快照偏舊（' + ageH.toFixed(1) + ' 小時），價位只供參考、等新快照再下結論。</div>';
    html += '<div class="signal-list">' + (d.instruments || []).map(card).join("") + '</div>';
    if (d.txo) {
      var t = d.txo;
      html += '<article class="signal-card fut-card"><div class="sig-left">' +
        '<div class="sig-symbol">台指選擇權 TXO ' + esc(t.month) + ' <span class="tag tag-neutral">' + esc(t.verdict) + '</span></div>' +
        '<div class="sig-meta mono">Call OI ' + fmt(t.callOi) + ' · Put OI ' + fmt(t.putOi) +
        ' · P/C OI ' + (t.putCallOiRatio == null ? "—" : t.putCallOiRatio) + '</div>' +
        '<div class="sig-meta mono">MaxPain ' + fmt(t.maxPain) + '（距現價 ' + (t.maxPainDistPct == null ? "—" : t.maxPainDistPct + "%") + '）' +
        (t.callWall ? ' · Call牆 ' + fmt(t.callWall.strike) : '') + (t.putWall ? ' · Put牆 ' + fmt(t.putWall.strike) : '') + '</div>' +
        '<div class="sig-meta">' + esc(t.callPutBias) + '</div>' +
        '<div class="sig-meta">' + esc(t.note) + '</div></div></article>';
    }
    if (d.putCallRatio)
      html += '<div class="sig-meta">期交所 Put/Call：量比 ' + d.putCallRatio.putCallVolumeRatioPct + '% · OI比 ' +
        d.putCallRatio.putCallOiRatioPct + '%（' + esc(d.putCallRatio.date) + '）</div>';
    if (d.usOptionsBias)
      html += '<article class="signal-card fut-card"><div class="sig-left">' +
        '<div class="sig-symbol">美股選擇權 Call/Put 偏向</div>' +
        '<div class="sig-meta">VIX ' + fmt(d.usOptionsBias.vix) + ' · ' + esc(d.usOptionsBias.bias) + '</div>' +
        '<div class="sig-meta">' + esc(d.usOptionsBias.gap) + '</div></div></article>';
    html += '<div class="sig-meta">來源：' + esc(d.source || "") + '。診斷分析非下單建議，期貨槓桿風險高、選擇權裸買有時間價值耗損。</div>';
    box.innerHTML = html;
  }
  window.scanFutures = function () {
    if (loaded) return; loaded = true;
    var box = el("futMeta"); if (!box) return;
    fetch("futures-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(render)
      .catch(function () {
        loaded = false;
        box.innerHTML = '<div class="reco-empty">期貨選擇權快照暫缺（後台產生中），不造假價位；稍後重開此分頁重試。</div>';
      });
  };
})();
