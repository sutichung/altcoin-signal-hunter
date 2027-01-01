"use strict";
/* 美股分岔口：美股掃描 / 議員交易（STOCK Act PTR 申報）
   申報依法可遲至交易後約 45 天、金額只是區間、含配偶/家屬帳戶。
   議員買進 ≠ 現在買點：永不單獨產生合格訊號，必須等美股掃描同檔合格
   （分數門檻+止損+TP）才考慮；賣出不跟賣放空（美股區只給買點）。 */
(function () {
  var state = { fork: "scan", filter: "all", search: "", snap: null, loaded: false, failed: false };
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function el(id) { return document.getElementById(id); }
  function isBuy(t) { return String(t || "").indexOf("Purchase") === 0; }
  function isSell(t) { return String(t || "").indexOf("Sale") === 0; }
  function typeZh(t) {
    if (t === "Purchase") return "買進";
    if (t === "Sale (Partial)") return "賣出（部分）";
    if (t === "Sale (Full)") return "賣出（全部）";
    if (t === "Sale") return "賣出";
    if (t === "Exchange") return "交換";
    return t || "—";
  }
  function officialDoc(u) {
    try { var h = new URL(u).hostname.toLowerCase();
      return /^https:\/\//i.test(u) && (h === "house.gov" || h === "senate.gov"
        || h.endsWith(".house.gov") || h.endsWith(".senate.gov")); }
    catch (e) { return false; }
  }
  function chamberZh(c) { return c === "senate" ? "參議員" : c === "house" ? "眾議員" : c || ""; }
  function conclusion(r) {
    if (isBuy(r.type)) return "等觸發現在不做：申報買進只是脈絡，等美股掃描同檔出現合格買點（門檻+止損+TP1/TP2）才考慮，不追申報日價格。";
    if (isSell(r.type)) return "不做：不跟賣放空；若已持有，回美股掃描看是否轉避開/觸發止損再決定。";
    return "不做：交換/其他申報不構成方向訊號，只觀察。";
  }
  function cardHtml(r) {
    var buy = isBuy(r.type), sell = isSell(r.type);
    return '<details class="card sig-row count"><summary class="sig-head">'
      + '<span class="sig-l1"><h3 class="sym">' + esc(r.ticker || "缺失") + '</h3>'
      + '<span class="sig-status badge ' + (buy ? "long up" : sell ? "short down" : "watch muted-txt") + '">' + esc(typeZh(r.type)) + '</span>'
      + '<span class="price mono">' + esc(r.amountRange || "未揭露") + '</span>'
      + '<span class="chg mono">' + (Number.isInteger(r.lagDays) && r.lagDays >= 0 ? r.lagDays + " 天" : "—") + '</span></span>'
      + '<span class="sig-l2">' + esc(r.member || "缺失") + ' · 交易日 ' + esc(r.tradeDate || "缺失") + ' · ' + esc(conclusion(r)) + '</span></summary>'
      + '<div class="sig-detail"><div class="sig-src">' + esc(r.asset || "缺失") + (r.ticker === "ANT" ? "（美股代號）" : "") + '</div>'
      + '<p class="pool-info"><b>' + esc(r.member || "缺失") + '</b> ' + esc(chamberZh(r.chamber))
      + (r.state ? " · " + esc(r.state) : "") + (r.party ? " · " + esc(r.party) : "")
      + (r.owner ? " · 帳戶 " + esc(r.owner) : "") + '</p>'
      + '<p class="pool-info">金額區間 <b>' + esc(r.amountRange || "未揭露") + '</b>（不是 exact 金額）'
      + ' · 交易日 ' + esc(r.tradeDate || "缺失") + ' · 申報日 ' + esc(r.filingDate || "缺失")
      + (Number.isInteger(r.lagDays) && r.lagDays >= 0 ? ' · 延遲 <b>' + r.lagDays + ' 天</b>' : "")
      + (r.late === true ? ' · <b>逾期申報</b>' : "") + '</p>'
      + '<div class="observe-note">' + esc(conclusion(r)) + '</div>'
      + (officialDoc(r.docUrl) ? '<p class="pool-info"><a href="' + esc(r.docUrl) + '" target="_blank" rel="noopener noreferrer" aria-label="官方申報文件：' + esc(r.ticker || "缺失") + '（' + esc(r.member || "缺失") + '，回查來源，新視窗開啟）">官方申報文件（回查來源）<span aria-hidden="true">（新視窗）</span></a></p>' : "")
      + '</div></details>';
  }
  var countTimer = null;
  function announceCount(n) {
    /* 篩選/搜尋後結果筆數以 sr-only status 告知（debounce，逐字輸入不洗版） */
    var s = el("congressCountStatus"); if (!s) return;
    if (countTimer) clearTimeout(countTimer);
    countTimer = setTimeout(function () {
      var t = "議員申報共 " + n + " 筆" + (n > 60 ? "，只顯示前 60 筆" : "");
      if (s.textContent !== t) s.textContent = t;
    }, 500);
    if (countTimer && countTimer.unref) countTimer.unref();
  }
  function render() {
    var box = el("congressCards"), meta = el("congressMeta");
    if (!box || !meta) return;
    /* 無障礙二審：卡片重建保留焦點序位 */
    var focusIdx=window.__dhA11y?window.__dhA11y.cap(box):-1;
    function restoreFocus() { if (window.__dhA11y) window.__dhA11y.res(box,focusIdx);
    }
    var snap = state.snap;
    if (!snap) {
      meta.innerHTML = '<div class="reco-empty">' + (state.failed
        ? "議員申報快照讀不到，fail-closed 不顯示跟單資訊，切回本分頁自動重試。"
        : "載入議員申報快照中…") + "</div>";
      box.innerHTML = "";
      restoreFocus();
      return;
    }
    var genOk = typeof snap.generatedAt==="number"&&Number.isFinite(snap.generatedAt)&&snap.generatedAt>0&&snap.generatedAt<=Date.now()+60000;
    var ageMs = genOk ? Math.max(0, Date.now() - snap.generatedAt) : null;
    var ageH = ageMs == null ? null : Math.floor(ageMs / 3600e3); /* 精確判偏舊，72.4h 不可四捨五入躲過 */
    var s = snap.summary || {};
    function count(v) { return Number.isInteger(v) && v >= 0 ? v : "缺失"; }
    function top(list) {
      return (Array.isArray(list) ? list : []).filter(function (x) {
        return x && typeof x === "object" && typeof x.ticker === "string" && x.ticker;
      }).map(function (x) {
        return x.ticker + "（" + count(x.members) + "人）";
      }).join("、") || "—";
    }
    meta.innerHTML = '<div class="observe-note count">'
      + (state.failed ? "⚠ 本輪更新失敗（抓取失敗或格式異常）：以下是上一份快照，只作背景，切回本分頁自動重試。<br>" : "")
      + "最新申報日 <b>" + esc(snap.latestDisclosure || "—") + "</b> · 快照 " + (ageH==null?"時間異常":(ageH<1?"不到 1 小時前" : ageH + " 小時前"))
      + (ageMs != null && ageMs > 72 * 3600e3 ? " · ⚠快照偏舊，只作背景" : "") + "<br>"
      + "近 30 天申報（交易日在 90 天內）" + count(s.rows30d) + " 筆 · " + count(s.members30d) + " 位議員 · " + count(s.tickers30d)
      + " 檔 · 中位申報延遲 <b>" + (typeof s.medianLagDays === "number"
          && Number.isFinite(s.medianLagDays) && s.medianLagDays >= 0
          ? s.medianLagDays + " 天" : "缺失") + "</b>（依法可至約45天，不是秒知道）<br>"
      + "近 30 天最多議員買進：" + esc(top(s.topBuys)) + "<br>"
      + "近 30 天最多議員賣出：" + esc(top(s.topSells)) + "<br>"
      + esc(snap.note || "缺失") + "<br>來源：" + esc(snap.source || "來源缺失") + "</div>";
    var items = (Array.isArray(snap.items) ? snap.items : []).filter(function (r) {
      if (!r || typeof r !== "object") return false;
      if (state.filter === "buy" && !isBuy(r.type)) return false;
      if (state.filter === "sell" && !isSell(r.type)) return false;
      if (state.search) {
        var q = state.search.toUpperCase();
        if (((r.ticker || "") + " " + (r.member || "") + " " + (r.asset || "")).toUpperCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    box.innerHTML = (ageMs != null && ageMs > 72 * 3600e3 ? '<div class="empty">⚠快照偏舊：以下申報只作背景，結論不作現況依據。</div>' : "") + (items.length ? items.slice(0, 60).map(cardHtml).join("")
      + (items.length > 60 ? '<div class="pool-info count">只顯示前 60 筆（共 ' + items.length + ' 筆），用搜尋縮小範圍。</div>' : "")
      : '<div class="empty">沒有符合篩選的申報。</div>');
    restoreFocus();
    announceCount(items.length);
  }
  function setFork(fork) {
    state.fork = fork;
    var view = el("usView"); if (!view) return;
    Array.prototype.forEach.call(view.children, function (child) {
      if (child.id === "usForkBar") return;
      if (child.id === "congressPane") { child.hidden = fork !== "congress"; return; }
      child.hidden = fork === "congress";
    });
    document.querySelectorAll("[data-usfork]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-usfork") === fork ? "true" : "false");
    });
    if (fork === "congress") { loadSnap(); render(); }
  }
  var snapLoading = false, snapFetchedAt = 0;
  function loadSnap() {
    /* 已載入但逾30分鐘也要重抓：長開/隔天回來不拿舊申報清單冒充最新（年齡標籤會更新） */
    if (snapLoading || (state.loaded && !state.failed && Date.now() - snapFetchedAt <= 30 * 60000)) return;
    snapLoading = true; state.failed = false; snapFetchedAt = Date.now();
    fetch("congress-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        if (!j || j.version !== 2 || (j.status !== "ok" && j.status !== "partial") || !Array.isArray(j.items)) throw new Error("bad snapshot");
        state.snap = j; state.loaded = true;
      })
      .catch(function () { state.failed = true; state.loaded = false; })
      .then(function () { snapLoading = false; if (state.fork === "congress") render(); });
  }
  function init() {
    var view = el("usView");
    if (!view || el("usForkBar")) return;
    var bar = document.createElement("div");
    bar.id = "usForkBar";
    bar.innerHTML = '<div class="filters" role="group" aria-label="美股子分頁">'
      + '<button type="button" data-usfork="scan" aria-pressed="true">美股掃描</button>'
      + '<button type="button" data-usfork="congress" aria-pressed="false">議員交易</button></div>'
      + '<p class="pool-info">子分頁：掃描給合格買點；議員交易看 STOCK Act 申報脈絡（延遲申報，不單獨跟單、不保證獲利）。</p>';
    view.insertBefore(bar, view.firstChild);
    var pane = document.createElement("div");
    pane.id = "congressPane"; pane.hidden = true;
    pane.innerHTML = '<section class="reco count" aria-label="議員交易申報專區">'
      + '<div class="reco-head"><h2>議員交易</h2><span class="reco-badge">申報延遲 · 不單獨跟單</span></div>'
      + '<div id="congressMeta"></div></section>'
      + '<div class="searchrow"><input id="congressSearchInput" type="search" placeholder="搜尋代號或議員，如 NVDA、Salazar" aria-label="搜尋議員交易"></div>'
      + '<div class="filters" role="group" aria-label="議員交易篩選">'
      + '<button type="button" data-congressfilter="all" aria-pressed="true">全部</button>'
      + '<button type="button" data-congressfilter="buy" aria-pressed="false">買進申報</button>'
      + '<button type="button" data-congressfilter="sell" aria-pressed="false">賣出申報</button></div>'
      + '<p class="sr-only" id="congressCountStatus" role="status"></p>'
      + '<div id="congressCards" class="grid"></div>';
    view.insertBefore(pane, bar.nextSibling);
    bar.querySelectorAll("[data-usfork]").forEach(function (b) {
      b.addEventListener("click", function () { setFork(b.getAttribute("data-usfork")); });
    });
    pane.querySelectorAll("[data-congressfilter]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.filter = b.getAttribute("data-congressfilter");
        pane.querySelectorAll("[data-congressfilter]").forEach(function (x) {
          x.setAttribute("aria-pressed", x === b ? "true" : "false");
        });
        render();
      });
    });
    el("congressSearchInput").addEventListener("input", function (e) {
      state.search = e.target.value.trim(); render();
    });
    /* 延遲載入：快照約150KB，點開議員交易分岔才抓，進站不佔頻寬 */
  }
  if(document.addEventListener)document.addEventListener("visibilitychange", function () {
    if (!document.hidden && state.fork === "congress") { loadSnap(); render(); }
  });
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="congress-snapshot.json"){loadSnap();render();}});
  window.DHCongress = { _state: state, _conclusion: conclusion, _setFork: setFork, _render: render };
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function(){idle(init);});
  else idle(init);
})();
