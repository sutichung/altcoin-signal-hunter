"use strict";
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
/* 開源模型投票面板（影子驗證中）：Toto/TiRex-2/Chronos-2/TimesFM 2.5/
   Kronos-mini 五模型 24h 方向投票 + 金融情緒背景。
   硬規則：影子驗證中，不進訊號、不加分、不放寬門檻；方向命中比例
   不是勝率（n=60，同一段行情、BTC/ETH 高相關）；與掃描衝突只降
   觀察、永不升級合格；不覆蓋假突破/莊家否決；無進場/止損/止盈。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>\"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function conclusion(asset) {
    if (!asset) return "模型資料缺失，fail-closed 不給結論，等觸發現在不做。";
    var up = asset.votes_up, down = asset.votes_down;
    var cons = asset.consistency;
    var dir = up > down ? "投票偏多" : down > up ? "投票偏空" : "投票平手";
    var agree = cons >= 0.8 ? "模型共識" : "分歧";
    return dir + " " + up + "↑/" + down + "↓ 一致性 " + Number(cons).toFixed(2)
      + " " + agree + " — 等觸發現在不做（影子驗證中，不進訊號）";
  }
  function render(d) {
    var view = document.getElementById("quantView");
    if (!view || document.getElementById("modelsPanel")) return;
    var genMs = d.generated_at_ms || Date.parse(d.generated_at_taipei || "");
    var ageH = isFinite(genMs) ? Math.max(0, Math.round((Date.now() - genMs) / 3600e3)) : null;
    var stale = ageH == null || ageH > 12;
    var html = '<details class="panel liq-panel" id="modelsPanel">'
      + '<summary>開源模型投票（影子驗證中） <span class="liq-sum">'
      + esc(d.generated_at_taipei || "時間不明")
      + (ageH == null ? "" : "（" + ageH + " 小時前）")
      + (stale ? " · ⚠偏舊，只作背景" : "") + "</span></summary><div>";
    ["BTC-USDT", "ETH-USDT"].forEach(function (sym) {
      var a = d.assets && d.assets[sym];
      if (!a) return;
      html += '<div class="observe-note"><b>' + esc(sym.replace("-USDT", ""))
        + "</b> " + esc(conclusion(a)) + "</div>";
      Object.keys(a.models || {}).forEach(function (k) {
        var m = a.models[k], wf = m.walkforward || {};
        html += '<p class="pool-info">' + esc(m.label) + " "
          + (m.direction === "up" ? "↑" : "↓") + " "
          + (m.pred_change_pct >= 0 ? "+" : "") + esc(m.pred_change_pct)
          + "%（24h 區間 " + esc(Math.round(m.q10_24h)) + "–" + esc(Math.round(m.q90_24h))
          + "）｜驗證命中 " + esc(wf.hits) + "/" + esc(wf.n)
          + "（n=" + esc(wf.n) + "，不是勝率）、MAE " + esc(wf.mae_pct) + "%</p>";
      });
    });
    var ev = d.ensemble_vote_walkforward && d.ensemble_vote_walkforward.metrics;
    if (ev) html += '<p class="pool-info">5 模型投票驗證：命中 ' + esc(ev.hits)
      + "/" + esc(ev.n) + "（n=" + esc(ev.n) + "）、成本後平均 "
      + esc(ev.cost_rule_avg_net_pct) + "%/筆 — 不是勝率、不是 edge 證明。</p>";
    var s = d.sentiment && d.sentiment.all;
    if (s) html += '<p class="pool-info">新聞情緒（' + esc(s.n) + " 則）：正 "
      + Math.round(s.positive * 1000) / 10 + "%／負 "
      + Math.round(s.negative * 1000) / 10 + "%／中性 "
      + Math.round(s.neutral * 1000) / 10 + "%，中性為主只作背景。</p>";
    html += '<p class="pool-info">影子驗證中，不進訊號、不加分；方向命中比例不是勝率'
      + "（n=60，同一段行情）；未通過樣本外+成本驗證前不影響合格判定，"
      + "與掃描衝突只降觀察、永不升級。</p>"
      + '<div id="agentRegistry"><p class="pool-info">AI agent 登錄表載入中…</p></div>'
      + "</div></details>";
    view.appendChild(Object.assign(document.createElement("div"), { innerHTML: html }).firstChild);
  }
  /* 統一 AI agent 登錄表（agents-snapshot.json，後端
     quant/agent_registry.py 產生）：15 個 agent 狀態與投票，
     統一格式方向/信心/時間戳/是否影子；信心是證據強度不是勝率，
     衝突只降觀察永不升級。快照缺失明說，不造假。 */
  function dirMark(d) {
    return d === 1 ? "↑偏多" : d === -1 ? "↓偏空"
      : d === 0 ? "—中性" : "棄權";
  }
  function renderRegistry(d) {
    var host = document.getElementById("agentRegistry");
    if (!host) return;
    if (!d || !Array.isArray(d.registry)) {
      host.innerHTML = '<p class="pool-info">AI agent 登錄表快照缺失，'
        + "fail-closed 不顯示假狀態。</p>";
      return;
    }
    var html = '<p class="pool-info"><b>AI agent 登錄表（'
      + d.registry.length + " 個）</b>統一格式：方向／信心（證據強度，"
      + "不是勝率）／時間戳／是否影子；衝突只降觀察、永不升級。</p>";
    ["BTC-USDT", "ETH-USDT"].forEach(function (sym) {
      var a = d.assets && d.assets[sym];
      if (!a) return;
      var g = a.aggregate || {};
      html += '<p class="pool-info"><b>' + esc(sym.replace("-USDT", ""))
        + " 模型投票 " + esc(g.up) + "↑/" + esc(g.down) + "↓</b>"
        + (g.consistency == null ? "" : " 一致性 "
          + Number(g.consistency).toFixed(2))
        + (g.consensus ? "（共識）" : "（分歧）") + "</p>";
      (a.agents || []).forEach(function (r) {
        html += '<p class="pool-info">' + esc(r.label) + " "
          + dirMark(r.direction)
          + (r.confidence == null ? "" : " 信心 "
            + Number(r.confidence).toFixed(2))
          + (r.shadow ? " · 影子" : "") + " — " + esc(r.reason) + "</p>";
      });
    });
    (d.sentiment_agents || []).forEach(function (r) {
      html += '<p class="pool-info">' + esc(r.label) + " "
        + dirMark(r.direction) + " · 影子 — " + esc(r.reason) + "</p>";
    });
    var byKind = {};
    d.registry.forEach(function (r) {
      byKind[r.kind] = (byKind[r.kind] || 0) + 1;
    });
    html += '<p class="pool-info">登錄組成：開源模型 '
      + (byKind.ml_model || 0) + "＋情緒 " + (byKind.sentiment || 0)
      + "＋規則 agent " + (byKind.rule || 0) + "（技術/莊家/新聞/量化/"
      + "風險/宏觀，每幣即時投票）＋診斷 agent "
      + (byKind.diagnostic || 0) + "（SMC/三角收斂/爆拉篩選）；"
      + "全部免費開源或自建規則，授權 MIT/Apache-2.0 已核對，"
      + "無付費模型。</p>";
    host.innerHTML = html;
  }
  function loadRegistry() {
    fetch("agents-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(renderRegistry)
      .catch(function () { renderRegistry(null); });
  }
  function load() {
    fetch("ensemble-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) { render(d); loadRegistry(); } })
      .catch(function () {});
  }
  if (typeof window !== "undefined") {
    window.DHModels = { _conclusion: conclusion };
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", function(){idle(load);}); else idle(load);
  }
  if (typeof module !== "undefined") module.exports = { _conclusion: conclusion };
})();
