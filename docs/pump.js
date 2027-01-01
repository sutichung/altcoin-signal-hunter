"use strict";
/* 爆拉幣候選面板（2026-12-24 @jamess_0415 檢查法）：底部橫盤
   >=30天 + 24h交易額>=20 萬 USDT + 日線大綠吞。
   硬規則：觀察名單、不是合格訊號，不加分、不放寬門檻；候選仍須
   主引擎合格（流動性/成本/假突破/出貨否決）才有進場價位；
   未確認前不追價。 */
(function () {
  /* idle 移入模組內，避免全域同名互蓋。 */
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function usd(v) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return "缺失";
    var a = Math.abs(v), s = v < 0 && a >= 0.5 ? "-" : "";
    var u = [[1e9,"B",2],[1e6,"M",1],[1e3,"K",0]];
    for (var i = 0; i < u.length; i++) {
      if (a >= u[i][0]) {
        var t = (a / u[i][0]).toFixed(u[i][2]);
        if (Number(t) >= 1000 && i > 0) return s + "$" + (a / u[i-1][0]).toFixed(u[i-1][2]) + u[i-1][1];
        return s + "$" + t + u[i][1];
      }
    }
    var t0 = a.toFixed(0); return Number(t0) >= 1000 ? "$1.0K" : "$" + t0;
  }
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
  function tierZh(t) {
    return t === "full_match" ? "完整符合" : t === "near" ? "接近" : "橫盤觀察";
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
  function renderFail() {
    var view = document.getElementById("quantView");
    var existing = document.getElementById("pumpPanel");
    if (existing && !(existing.getAttribute && existing.getAttribute("data-dh-fail") === "1")) {
      markRefreshFail(existing); return;
    }
    if (!view || existing) return;
    view.appendChild(Object.assign(document.createElement("div"),
      { innerHTML: '<details class="panel liq-panel count" id="pumpPanel" data-dh-fail="1" open>'
        + '<summary>爆拉幣候選（底部橫盤＋大綠吞） <span class="liq-sum">⚠快照暫缺</span></summary><div>'
        + '<p class="pool-info">爆拉快照讀不到（抓取失敗或格式異常），fail-closed 不顯示假候選、不作方向依據；背景自動重試，稍後切回或重開頁面也會重抓。觀察名單非合格訊號，不保證獲利。</p>'
        + "</div></details>" }).firstChild);
  }

  /* OKX 手機直連複核（2027-01-01 使用者指定）：候選名單/分級仍以後端
     快照為準（全池日線掃描不搬手機），但列出的完整符合/接近候選的
     現價、今日實體、24h 交易額改手機直連 OKX 官方網域即時複核；
     直連失敗退回快照值並標示。觀察名單非合格訊號，不判合格。 */
  function apiNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v !== "string" || !/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())) return null;
    var n = Number(v); return Number.isFinite(n) ? n : null;
  }
  function okxDirect(path) {
    var hosts = ["https://www.okx.com", "https://openapi.okx.com"], i = 0;
    function go() {
      if (i >= hosts.length) return Promise.reject(new Error("OKX unreachable"));
      var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 12000);
      return fetch(hosts[i++] + path, { signal: ctrl.signal, headers: { accept: "application/json" } })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) {
          if (!j || j.code !== "0" || !Array.isArray(j.data)) throw new Error("OKX code " + (j && j.code));
          return j.data;
        })
        .catch(function (e) { if (i < hosts.length) return go(); throw e; })
        .finally(function () { clearTimeout(t); });
    }
    return go();
  }
  function overlayDirect(d) {
    var list = (Array.isArray(d.candidates) ? d.candidates : [])
      .filter(function (c) { return c && (c.tier === "full_match" || c.tier === "near")
        && typeof c.symbol === "string" && /^[A-Z0-9]{1,20}$/.test(c.symbol); })
      .slice(0, 15);
    if (!list.length) { d._directAt = null; return Promise.resolve(d); }
    return okxDirect("/api/v5/market/tickers?instType=SWAP").then(function (rows) {
      var byInst = {};
      rows.forEach(function (t) { if (t && t.instId) byInst[t.instId] = t; });
      return Promise.all(list.map(function (c) {
        var t = byInst[c.symbol + "-USDT-SWAP"];
        var last = t ? apiNum(t.last) : null;
        var ts = t ? apiNum(t.ts) : null;
        var fresh = ts != null && ts > 0 && ts <= Date.now() + 60000
          && Date.now() - ts <= 15 * 60000;
        if (last != null && last > 0 && fresh) {
          c._directPrice = last;
          var vol = apiNum(t.volCcy24h);
          if (vol != null && vol >= 0) c._directNotional = vol * last;
        }
        return okxDirect("/api/v5/market/candles?instId=" + c.symbol + "-USDT-SWAP&bar=1D&limit=2")
          .then(function (candles) {
            var r = candles && candles[0];
            var o = r ? apiNum(r[1]) : null, cl = r ? apiNum(r[4]) : null;
            if (o != null && o > 0 && cl != null && cl > 0)
              c._directBodyPct = (cl - o) / o;
          })
          .catch(function () { /* 單幣 K 線失敗保留快照實體，標示以 _directPrice 為準 */ });
      })).then(function () { d._directAt = Date.now(); return d; });
    }).catch(function () { d._directAt = null; return d; });
  }
  function render(d) {
    var view = document.getElementById("quantView");
    if (!view) return;
    var existing = document.getElementById("pumpPanel");
    var wasOpen = existing ? !!existing.open : true; /* 首次預設展開，之後尊重使用者開合 */
    if (!d || typeof d !== "object" || Array.isArray(d)) { renderFail(); return; }
    var genMs = d.generated_at_ms || null;
    var ageMs = typeof genMs==="number"&&Number.isFinite(genMs)&&genMs>0&&genMs<=Date.now()+60000 ? Math.max(0, Date.now() - genMs) : null;
    var ageH = ageMs == null ? null : Math.floor(ageMs / 3600e3);
    var stale = ageMs == null || ageMs > 12 * 3600e3;
    var seenSym = {};
    var cands = (Array.isArray(d.candidates) ? d.candidates : []).filter(function (c) {
      if (!c || typeof c !== "object" || typeof c.symbol !== "string" || !c.symbol
        || (c.tier !== "full_match" && c.tier !== "near" && c.tier !== "base_watch")) return false;
      if (seenSym[c.symbol]) return false; /* 重複列不雙計 */
      seenSym[c.symbol] = 1; return true; });
    var full = cands.filter(function (c) { return c.tier === "full_match"; });
    var near = cands.filter(function (c) { return c.tier === "near"; });
    var base = cands.filter(function (c) { return c.tier === "base_watch"; });
    var html = '<details class="panel liq-panel count" id="pumpPanel" open>'
      + '<summary>爆拉幣候選（底部橫盤＋大綠吞） <span class="liq-sum">'
      + "完整符合 " + full.length + " · 接近 " + near.length
      + " · 橫盤觀察 " + base.length
      + (ageH == null ? "" : " · 快照 " + (ageH<1?"不到 1 小時前" : ageH + " 小時前"))
      + (stale ? " · ⚠偏舊，只作背景" : "")
      + (d._directAt ? " · 價位 OKX 手機直連複核" : " · 直連失敗顯示快照價")
      + "</span></summary><div>"
      + '<div class="observe-note">觀察名單、不是合格訊號：等回測守住'
      + "＋主引擎合格才做，現在不追價。</div>";
    full.concat(near).slice(0, 15).forEach(function (c) {
      var direct = typeof c._directPrice === "number" && Number.isFinite(c._directPrice) && c._directPrice > 0;
      var effPrice = direct ? c._directPrice : c.price;
      var price = typeof effPrice === "number" && Number.isFinite(effPrice) && effPrice > 0 && effPrice <= 1e12
        ? fmtSig(effPrice) : "缺失";
      var effBody = typeof c._directBodyPct === "number" && Number.isFinite(c._directBodyPct)
        ? c._directBodyPct : c.today_body_pct;
      var body = typeof effBody === "number" && Number.isFinite(effBody)
        && effBody >= -1 && effBody <= 10
        ? (Number((effBody * 100).toFixed(1)) === 0 ? "0.0" : (effBody >= 0 ? "+" : "") + (effBody * 100).toFixed(1)) + "%" : "缺失";
      var width = typeof c.base_width_pct === "number" && Number.isFinite(c.base_width_pct)
        && c.base_width_pct >= 0 && c.base_width_pct <= 5 ? Math.round(c.base_width_pct * 100) + "%" : "缺失";
      html += '<p class="pool-info"><b>' + esc(c.symbol) + "</b> ["
        + tierZh(c.tier) + "] " + (direct ? "OKX手機直連價 " : stale ? "快照價 " : "現價 ") + esc(price)
        + (direct ? " 直連今日實體 " : stale ? " 快照日實體 " : " 今日實體 ") + body + " 橫盤寬度 " + width + " "
        + (c.pumped_before === true ? "拉過又橫"
           : c.pumped_before === false ? "沒拉過底部橫" : "歷史不足，拉過與否未知")
        + " 24h 交易額（USDT）" + usd(typeof c._directNotional === "number" && Number.isFinite(c._directNotional) ? c._directNotional : c.notional_24h_usdt)
        + "<br>" + esc(c.conclusion || "等回測守住＋主引擎合格才做，現在不追價。") + "</p>";
    });
    if (full.length + near.length > 15)
      html += '<p class="pool-info">完整符合＋接近共 ' + (full.length + near.length) + ' 隻，僅列前 15 隻。</p>';
    if (!cands.length)
      html += '<p class="pool-info">' + ((Number.isInteger(d.fetch_failed) && d.fetch_failed > 0) || !(Number.isInteger(d.pool_size) && d.pool_size > 0)
        ? "候選清單為空但抓取不完整（失敗 " + (Number.isInteger(d.fetch_failed) && d.fetch_failed >= 0 ? d.fetch_failed : "不明") + " 幣／池大小缺失），不能宣稱無候選，現在不做、不追價。"
        : "目前無爆拉候選（完整符合／接近／橫盤觀察皆 0）：等底部橫盤＋大綠吞出現再看，現在不做、不追價。") + '</p>';
    if (base.length) {
      html += '<p class="pool-info">橫盤觀察（還沒大綠吞，等觸發）：'
        + base.slice(0, 20).map(function (c) { return esc(c.symbol); }).join("、")
        + (base.length > 20 ? " 等 " + base.length + " 隻" : "") + "</p>";
    }
    html += '<p class="pool-info">規則：' + esc(d.rule || "")
      + " 池 " + (Number.isInteger(d.pool_size) && d.pool_size >= 0 ? d.pool_size : "缺失")
      + " 幣（OKX 公開日線）"
      + (Number.isInteger(d.fetch_failed) && d.fetch_failed > 0 ? "，抓取失敗 " + d.fetch_failed + " 幣（候選可能不完整）" : "")
      + "。觀察名單非合格訊號，不加分、不放寬門檻、不保證獲利。</p></div></details>";
    swapPanel(existing, html, function () {
      view.appendChild(Object.assign(document.createElement("div"),
        { innerHTML: html }).firstChild); });
    var el = document.getElementById("pumpPanel"); if (el) el.open = wasOpen;
  }
  var tries = 0, lastLoadAt = 0, loading = false;
  function load() {
    if (loading) return; /* 回前景/定期/重試併發不重疊抓，防舊回應蓋新快照 */
    loading = true; lastLoadAt = Date.now();
    fetch("pump-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { if (!d || !Array.isArray(d.candidates) || (d.version !== undefined && d.version !== 1)) throw new Error("pump contract"); tries = 0; return overlayDirect(d).then(render); })
      .catch(function () { renderFail(); if (++tries <= 10) (function(){var t=setTimeout(load,60000);if(t&&t.unref)t.unref();})(); })
      .finally(function () { loading = false; });
  }
  /* 成功後也要更新：PWA 隔天回前景/長開時舊快照年齡標籤與結論會冒充現況。
     回前景逾15分鐘或失敗面板即重抓；前景每15分鐘檢查一次（重試上限用完也能恢復）。 */
  document.addEventListener("visibilitychange", function () {
    var el = document.getElementById("pumpPanel");
    if (!document.hidden && ((el && el.getAttribute && el.getAttribute("data-dh-fail") === "1")
        || Date.now() - lastLoadAt > 15 * 60000)) load();
  });
  if (typeof setInterval === "function")
    setInterval(function () { if (!document.hidden && Date.now() - lastLoadAt >= 15 * 60000) load(); }, 15 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="pump-snapshot.json"){load();}});
  window.DHPump = { _render: render, _overlayDirect: overlayDirect };
  if (typeof window !== "undefined") {
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", function(){idle(load);}); else idle(load);
  }
})();
