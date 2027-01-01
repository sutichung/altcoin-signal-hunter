"use strict";
/* 開源模型投票面板（影子驗證中）：Toto/TiRex-2/Chronos-2/TimesFM 2.5/
   Kronos-mini 五模型 24h 方向投票 + 金融情緒背景。
   硬規則：影子驗證中，不進訊號、不加分、不放寬門檻；方向命中比例
   不是勝率（n=60，同一段行情、BTC/ETH 高相關）；與掃描衝突只降
   觀察、永不升級合格；不覆蓋假突破/莊家否決；無進場/止損/止盈。 */
(function () {
  /* idle 移入模組內，避免全域同名互蓋。 */
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fin(v) { return typeof v === "number" && Number.isFinite(v) ? v : null; }
  /* 無時區日期字串 Safari 為 Invalid Date、其他瀏覽器當裝置本地時區，
     裝置不在台北時會把舊快照算成新鮮；只接受帶 Z/offset 的 ISO。 */
  function parseTs(v) {
    if (typeof v !== "string") return NaN;
    var t = v.trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(t);
    if (!m) return NaN;
    /* Date.parse 會把 2/30、24:00 滾動成有效日期，畸形時間不得冒充新鮮快照 */
    var y = +m[1], mo = +m[2], d = +m[3], hh = +m[4], mi = +m[5], ss = m[6] == null ? 0 : +m[6];
    var dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28,
      31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (!dim || d < 1 || d > dim || hh > 23 || mi > 59 || ss > 59) return NaN;
    if (m[7].toUpperCase() !== "Z") {
      var off = m[7].replace(":", "");
      if (+off.slice(1, 3) > 14 || +off.slice(3, 5) > 59) return NaN;
    }
    return Date.parse(t);
  }
  function count(v) { return Number.isInteger(v) && v >= 0 ? v : null; }
  function conclusion(asset) {
    if (!asset) return "模型資料缺失，fail-closed 不給結論，等觸發現在不做。";
    var up = count(asset.votes_up), down = count(asset.votes_down);
    var cons = fin(asset.consistency);
    if (up == null || down == null || cons == null || cons < 0 || cons > 1
        || up + down === 0
        || Math.abs(cons - Math.max(up, down) / (up + down)) > 0.011)
      return "模型投票資料異常，fail-closed 不給結論，等觸發現在不做。";
    var dir = up > down ? "投票偏多" : down > up ? "投票偏空" : "投票平手";
    var agree = cons >= 0.8 ? "模型共識" : "分歧";
    return dir + " " + up + "↑/" + down + "↓ 一致性 " + cons.toFixed(2)
      + " " + agree + " — 等觸發現在不做（影子驗證中，不進訊號）";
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
  function render(d) {
    var view = document.getElementById("quantView");
    if (!view) return;
    var existing = document.getElementById("modelsPanel");
    var wasOpen = !!(existing && existing.open);
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
        markRefreshFail(existing); return;
      }
      if (existing) return;
      view.appendChild(Object.assign(document.createElement("div"), { innerHTML:
        '<details class="panel liq-panel count" id="modelsPanel" data-dh-fail="1"><summary>開源模型投票（影子驗證中） '
        + '<span class="liq-sum">快照缺失</span></summary><div>'
        + '<p class="pool-info">模型快照載入失敗，fail-closed 不給結論、不補假數字；背景自動重試，稍後切回或重開頁面也會重抓。</p>'
        + '<div id="agentRegistry"><p class="pool-info">AI agent 登錄表載入中…</p></div>'
        + "</div></details>" }).firstChild);
      return;
    }
    var genMs = fin(d.generated_at_ms) != null ? d.generated_at_ms
      : parseTs(d.generated_at_taipei);
    var ageH = typeof genMs==="number"&&Number.isFinite(genMs)&&genMs>0&&genMs<=Date.now()+60000 ? (Date.now() - genMs) / 3600e3 : null;
    var stale = ageH == null || ageH > 12;
    var html = '<details class="panel liq-panel count" id="modelsPanel">'
      + '<summary>開源模型投票（影子驗證中） <span class="liq-sum">'
      + esc(d.generated_at_taipei || "時間不明")
      + (ageH == null ? "" : "（" + (Math.floor(ageH)<1?"不到 1 小時前" : Math.floor(ageH) + " 小時前") + "）")
      + (stale ? " · ⚠偏舊，只作背景" : "") + "</span></summary><div>";
    var shownAssets = ["BTC-USDT", "ETH-USDT"].filter(function (sym) {
      return d.assets && d.assets[sym] && typeof d.assets[sym] === "object"; });
    if (!shownAssets.length)
      html += '<p class="pool-info">模型資產資料缺失，fail-closed 不給結論，等觸發現在不做。</p>';
    shownAssets.forEach(function (sym) {
      var a = d.assets[sym];
      html += '<div class="observe-note"><b>' + esc(sym.replace("-USDT", ""))
        + "</b> " + esc(conclusion(a)) + "</div>";
      var modelRows = (a.models && typeof a.models === "object" && !Array.isArray(a.models)) ? a.models : {};
      var dirUp = Object.keys(modelRows).filter(function (k) { return modelRows[k] && modelRows[k].direction === "up"; }).length;
      var dirDown = Object.keys(modelRows).filter(function (k) { return modelRows[k] && modelRows[k].direction === "down"; }).length;
      if ((count(a.votes_up) != null && a.votes_up !== dirUp)
          || (count(a.votes_down) != null && a.votes_down !== dirDown))
        html += '<p class="pool-info">⚠ 投票總數與逐模型方向不一致，投票結論只作背景、不當共識。</p>';
      Object.keys(modelRows).forEach(function (k) {
        var m = modelRows[k] || {}, wf = m.walkforward || {};
        var pred = fin(m.pred_change_pct), q10 = fin(m.q10_24h), q90 = fin(m.q90_24h);
        if (pred != null && ((m.direction === "up" && pred < 0) || (m.direction === "down" && pred > 0))) pred = null;
        var hits = count(wf.hits), wn = count(wf.n), mae = fin(wf.mae_pct);
        html += '<p class="pool-info">' + esc(m.label || k) + " "
          + (m.direction === "up" ? '<span aria-hidden="true">↑</span><span class="sr-only">偏多</span>' : m.direction === "down" ? '<span aria-hidden="true">↓</span><span class="sr-only">偏空</span>' : "—方向缺失") + " "
          + (pred == null ? "預測變化缺失" : (Number(pred.toFixed(2)) === 0 ? "0.00" : (pred >= 0 ? "+" : "") + pred.toFixed(2)) + "%")
          + "（24h 區間 " + (q10 == null || q90 == null || q10 > q90
              ? "缺失" : Math.round(q10) + "–" + Math.round(q90)) + "）"
          + "｜驗證命中 " + (hits == null || wn == null || wn === 0 || hits > wn
              ? "缺失" : hits + "/" + wn + "（n=" + wn + "，不是勝率）")
          + "、MAE " + (mae == null || mae < 0 ? "缺失" : mae.toFixed(2) + "%") + "</p>";
      });
    });
    var ev = d.ensemble_vote_walkforward && d.ensemble_vote_walkforward.metrics;
    if (ev && count(ev.hits) != null && count(ev.n) != null && ev.n > 0
        && ev.hits <= ev.n && fin(ev.cost_rule_avg_net_pct) != null) {
      var _mi=d.ensemble_vote_walkforward&&d.ensemble_vote_walkforward.models_included; html += '<p class="pool-info">'+(Array.isArray(_mi)&&_mi.length?_mi.length+' 模型':'模型')+'投票驗證：命中 ' + ev.hits
        + "/" + ev.n + "（n=" + ev.n + "）、成本後平均 "
        + (Number(ev.cost_rule_avg_net_pct.toFixed(3)) === 0 ? "0.000" : ev.cost_rule_avg_net_pct.toFixed(3)) + "%/筆 — 不是勝率、不是 edge 證明。</p>"; }
    var s = d.sentiment && d.sentiment.all;
    var ratio = function (v) { return fin(v) != null && v >= 0 && v <= 1 ? v : null; };
    if (s && count(s.n) != null && ratio(s.positive) != null
        && ratio(s.negative) != null && ratio(s.neutral) != null
        && Math.abs(s.positive + s.negative + s.neutral - 1) <= 0.02)
      html += '<p class="pool-info">新聞情緒模型估計（FinBERT，非事實查核；' + s.n + " 則）：正 "
        + Math.round(s.positive * 1000) / 10 + "%／負 "
        + Math.round(s.negative * 1000) / 10 + "%／中性 "
        + Math.round(s.neutral * 1000) / 10 + "%，只作背景。</p>";
    html += '<p class="pool-info">影子驗證中，不進訊號、不加分；方向命中比例不是勝率'
      + (ev && count(ev.n) != null ? "（驗證 n=" + ev.n + "，同一段行情）" : "（驗證樣本見上，同一段行情）")
      + "；未通過樣本外+成本驗證前不影響合格判定，"
      + "與掃描衝突只降觀察、永不升級；歷史命中不代表未來。</p>"
      + '<div id="agentRegistry"><p class="pool-info">AI agent 登錄表載入中…</p></div>'
      + "</div></details>";
    swapPanel(existing, html, function () {
      view.appendChild(Object.assign(document.createElement("div"), { innerHTML: html }).firstChild); });
    var el = document.getElementById("modelsPanel"); if (el) el.open = wasOpen;
  }
  /* 統一 AI agent 登錄表（agents-snapshot.json，後端產生）：15 個 agent 狀態與投票，
     統一格式方向/信心/時間戳/是否影子；信心是證據強度不是勝率，
     衝突只降觀察永不升級。快照缺失明說，不造假。 */
  function dirMark(d) {
    return d === 1 ? "↑偏多" : d === -1 ? "↓偏空"
      : d === 0 ? "—中性" : "棄權";
  }
  function renderRegistry(d) {
    var host = document.getElementById("agentRegistry");
    if (!host) return;
    if (!d || !Array.isArray(d.registry) || !d.registry.length) {
      host.innerHTML = '<p class="pool-info">AI agent 登錄表快照缺失，'
        + "fail-closed 不顯示假狀態。</p>";
      return;
    }
    var regMs = fin(d.generated_at_ms) != null ? d.generated_at_ms
      : fin(d.refreshed_at_ms);
    var regAgeMs = regMs != null && regMs > 0 && regMs <= Date.now() + 60000
      ? Math.max(0, Date.now() - regMs) : null;
    var regStale = regAgeMs == null || regAgeMs > 12 * 3600e3; /* 與模型面板同窗 12h */
    var html = '<p class="pool-info"><b>AI agent 登錄表（'
      + d.registry.length + " 個）</b>統一格式：方向／信心（證據強度，"
      + "不是勝率）／時間戳／是否影子；衝突只降觀察、永不升級。"
      + (regAgeMs == null ? " ⚠快照時間異常，以下投票只作背景。"
        : " 快照 " + (Math.floor(regAgeMs/3600e3)<1?"不到 1 小時前" : Math.floor(regAgeMs / 3600e3) + " 小時前")
          + (regStale ? " ⚠偏舊，以下投票只作背景、不當即時共識。" : "。"))
      + "</p>";
    ["BTC-USDT", "ETH-USDT"].forEach(function (sym) {
      var a = d.assets && d.assets[sym];
      if (!a) return;
      var g = a.aggregate || {};
      var agentRows = Array.isArray(a.agents) ? a.agents.length : 0;
      var gOk = count(g.up) != null && count(g.down) != null
        && g.up + g.down > 0 && (!agentRows || g.up + g.down <= agentRows)
        && fin(g.consistency) != null && g.consistency >= 0 && g.consistency <= 1
        && Math.abs(g.consistency - Math.max(g.up, g.down) / (g.up + g.down)) <= 0.011;
      html += '<p class="pool-info"><b>' + esc(sym.replace("-USDT", ""))
        + " 模型投票 " + (gOk ? g.up + "↑/" + g.down + "↓" : "資料異常") + "</b>"
        + (gOk ? " 一致性 " + g.consistency.toFixed(2)
            + (g.consistency >= 0.8 ? "（共識）" : "（分歧）")
          : " fail-closed 不給共識結論") + "</p>";
      (Array.isArray(a.agents) ? a.agents : []).forEach(function (r) {
        r = r || {};
        html += '<p class="pool-info">' + esc(r.label || "agent 名稱缺失") + " "
          + dirMark(r.direction)
          + (fin(r.confidence) == null || r.confidence < 0 || r.confidence > 1
            ? " 信心缺失" : " 信心 " + r.confidence.toFixed(2))
          + (r.shadow ? " · 影子" : "") + " — " + esc(r.reason || "理由缺失") + "</p>";
      });
    });
    (Array.isArray(d.sentiment_agents) ? d.sentiment_agents : []).forEach(function (r) {
      r = r || {};
      html += '<p class="pool-info">' + esc(r.label || "agent 名稱缺失") + " "
        + dirMark(r.direction) + " · 影子 — " + esc(r.reason || "理由缺失") + "</p>";
    });
    var byKind = {};
    d.registry.forEach(function (r) {
      if (!r || typeof r !== "object") return;
      if (["ml_model", "sentiment", "rule", "diagnostic"].indexOf(r.kind) >= 0)
        byKind[r.kind] = (byKind[r.kind] || 0) + 1;
    });
    html += '<p class="pool-info">登錄組成：開源模型 '
      + (byKind.ml_model || 0) + "＋情緒 " + (byKind.sentiment || 0)
      + "＋規則 agent " + (byKind.rule || 0) + "（技術/莊家/新聞/量化/"
      + "風險/宏觀，每幣規則投票）＋診斷 agent "
      + (byKind.diagnostic || 0) + "（SMC/三角收斂/爆拉篩選）；"
      + "全部免費開源或自建規則，授權 MIT/Apache-2.0 已核對，"
      + "無付費模型。</p>";
    host.innerHTML = html;
  }
  var regTries = 0, tries = 0, lastLoadAt = 0, loading = false, regLoading = false;
  function loadRegistry() {
    if (regLoading) return; regLoading = true;
    fetch("agents-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 1 || d.shadow_only !== true) throw new Error("agents contract"); regTries = 0; renderRegistry(d); })
      .catch(function () {
        renderRegistry(null);
        if (++regTries <= 10) (function(){var t=setTimeout(loadRegistry,60000);if(t&&t.unref)t.unref();})();
      })
      .finally(function () { regLoading = false; });
  }
  function load() {
    if (loading) return; loading = true; lastLoadAt = Date.now();
    fetch("ensemble-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || d.version !== 1 || d.shadow_only !== true) throw new Error("ensemble contract"); tries = 0; render(d); loadRegistry(); })
      .catch(function () {
        render(null); loadRegistry();
        if (++tries <= 10) (function(){var t=setTimeout(load,60000);if(t&&t.unref)t.unref();})();
      })
      .finally(function () { loading = false; });
  }
  function refreshStale() {
    if (document.hidden) return;
    if (tries > 0 || Date.now() - lastLoadAt > 15 * 60000) load();
    else if (regTries > 0) loadRegistry();
  }
  document.addEventListener("visibilitychange", refreshStale);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="ensemble-snapshot.json"){load();}});
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="agents-snapshot.json"){loadRegistry();}});
  if (typeof setInterval === "function") setInterval(refreshStale, 15 * 60000);
  if (typeof window !== "undefined") {
    window.DHModels = { _conclusion: conclusion, _render: render, _renderRegistry: renderRegistry };
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", function(){idle(load);}); else idle(load);
  }
  if (typeof module !== "undefined") module.exports = { _conclusion: conclusion };
})();
