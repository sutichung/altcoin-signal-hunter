"use strict";
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
/* 爆拉幣候選面板（2026-12-24 @jamess_0415 檢查法）：底部橫盤
   >=30天 + 24h交易額>=20萬U + 日線大綠吞。
   硬規則：觀察名單、不是合格訊號，不加分、不放寬門檻；候選仍須
   主引擎合格（流動性/成本/假突破/出貨否決）才有進場價位；
   未確認前不追價。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function usd(v) {
    if (v == null || !isFinite(v)) return "缺失";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(0) + "K";
    return "$" + Math.round(v);
  }
  function tierZh(t) {
    return t === "full_match" ? "完整符合" : t === "near" ? "接近" : "橫盤觀察";
  }
  function render(d) {
    var view = document.getElementById("quantView");
    if (!view || document.getElementById("pumpPanel")) return;
    var genMs = d.generated_at_ms || null;
    var ageH = genMs ? Math.max(0, Math.round((Date.now() - genMs) / 3600e3)) : null;
    var stale = ageH == null || ageH > 12;
    var cands = d.candidates || [];
    var full = cands.filter(function (c) { return c.tier === "full_match"; });
    var near = cands.filter(function (c) { return c.tier === "near"; });
    var base = cands.filter(function (c) { return c.tier === "base_watch"; });
    var html = '<details class="panel liq-panel" id="pumpPanel" open>'
      + '<summary>爆拉幣候選（底部橫盤＋大綠吞） <span class="liq-sum">'
      + "完整符合 " + full.length + " · 接近 " + near.length
      + " · 橫盤觀察 " + base.length
      + (ageH == null ? "" : " · 快照 " + ageH + " 小時前")
      + (stale ? " · ⚠偏舊，只作背景" : "") + "</span></summary><div>"
      + '<div class="observe-note">觀察名單、不是合格訊號：等回測守住'
      + "＋主引擎合格才做，現在不追價。</div>";
    full.concat(near).slice(0, 15).forEach(function (c) {
      html += '<p class="pool-info"><b>' + esc(c.symbol) + "</b> ["
        + tierZh(c.tier) + "] 現價 " + esc(Number(c.price).toPrecision(5))
        + " 今日實體 " + (c.today_body_pct >= 0 ? "+" : "")
        + (c.today_body_pct * 100).toFixed(1) + "% 橫盤寬度 "
        + Math.round(c.base_width_pct * 100) + "% "
        + (c.pumped_before ? "拉過又橫" : "沒拉過底部橫")
        + " 24h " + usd(c.notional_24h_usdt)
        + "<br>" + esc(c.conclusion) + "</p>";
    });
    if (base.length) {
      html += '<p class="pool-info">橫盤觀察（還沒大綠吞，等觸發）：'
        + base.slice(0, 20).map(function (c) { return esc(c.symbol); }).join("、")
        + (base.length > 20 ? " 等 " + base.length + " 隻" : "") + "</p>";
    }
    html += '<p class="pool-info">規則：' + esc(d.rule || "")
      + " 池 " + esc(d.pool_size) + " 幣（OKX 公開日線）。</p></div></details>";
    view.appendChild(Object.assign(document.createElement("div"),
      { innerHTML: html }).firstChild);
  }
  function load() {
    fetch("pump-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) render(d); })
      .catch(function () {});
  }
  if (typeof window !== "undefined") {
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", function(){idle(load);}); else idle(load);
  }
})();
