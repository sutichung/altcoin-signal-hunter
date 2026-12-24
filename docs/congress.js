"use strict";
/* 美股分岔口：美股掃描 / 議員交易（STOCK Act PTR 申報）
   申報依法可遲至交易後約45天、金額只是區間、含配偶/家屬帳戶。
   議員買進 ≠ 現在買點：永不單獨產生合格訊號，必須等美股掃描同檔合格
   （分數門檻+止損+TP）才考慮；賣出不跟賣放空（美股區只給買點）。 */
(function () {
  var state = { fork: "scan", filter: "all", search: "", snap: null, loaded: false };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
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
  function chamberZh(c) { return c === "senate" ? "參議員" : c === "house" ? "眾議員" : c || ""; }
  function conclusion(r) {
    if (isBuy(r.type)) return "等觸發現在不做：申報買進只是脈絡，等美股掃描同檔出現合格買點（門檻+止損+TP1/TP2）才考慮，不追申報日價格。";
    if (isSell(r.type)) return "不做：不跟賣放空；若已持有，回美股掃描看是否轉避開/觸發止損再決定。";
    return "不做：交換/其他申報不構成方向訊號，只觀察。";
  }
  function cardHtml(r) {
    var buy = isBuy(r.type), sell = isSell(r.type);
    return '<article class="card ' + (buy ? "qualified-long" : sell ? "qualified-short" : "") + '">'
      + '<div class="card-head"><div class="sym">' + esc(r.ticker)
      + '<small>' + esc(r.asset) + (r.ticker === "ANT" ? "（美股代號，與 ANT 幣無關）" : "") + '</small></div>'
      + '<span class="badge ' + (buy ? "long" : sell ? "short" : "watch") + '">' + esc(typeZh(r.type)) + '</span></div>'
      + '<p class="pool-info"><b>' + esc(r.member) + '</b> ' + esc(chamberZh(r.chamber))
      + (r.state ? " · " + esc(r.state) : "") + (r.party ? " · " + esc(r.party) : "")
      + (r.owner ? " · 帳戶 " + esc(r.owner) : "") + '</p>'
      + '<p class="pool-info">金額區間 <b>' + esc(r.amountRange || "未揭露") + '</b>（不是 exact 金額）'
      + ' · 交易日 ' + esc(r.tradeDate) + ' · 申報日 ' + esc(r.filingDate)
      + (r.lagDays != null ? ' · 延遲 <b>' + r.lagDays + ' 天</b>' : "")
      + (r.late ? ' · <b>逾期申報</b>' : "") + '</p>'
      + '<div class="observe-note">' + esc(conclusion(r)) + '</div>'
      + (r.docUrl ? '<p class="pool-info"><a href="' + esc(/^https?:\/\//i.test(r.docUrl||'')?r.docUrl:'#') + '" target="_blank" rel="noopener noreferrer">官方申報文件（回查來源）</a></p>' : "")
      + '</article>';
  }
  function render() {
    var box = el("congressCards"), meta = el("congressMeta");
    if (!box || !meta) return;
    var snap = state.snap;
    if (!snap) {
      meta.innerHTML = '<div class="reco-empty">' + (state.loaded
        ? "議員申報快照讀不到，fail-closed 不顯示跟單資訊，稍後重試。"
        : "載入議員申報快照中…") + "</div>";
      box.innerHTML = "";
      return;
    }
    var ageH = Math.max(0, Math.round((Date.now() - snap.generatedAt) / 3600e3));
    var s = snap.summary || {};
    function top(list) {
      return (list || []).map(function (x) { return x.ticker + "（" + x.members + "人）"; }).join("、") || "—";
    }
    meta.innerHTML = '<div class="reco-empty" style="text-align:left">'
      + "最新申報日 <b>" + esc(snap.latestDisclosure || "—") + "</b> · 快照 " + ageH + " 小時前"
      + (ageH > 72 ? " · ⚠快照偏舊，只作背景" : "") + "<br>"
      + "近30天申報 " + (s.rows30d || 0) + " 筆 · " + (s.members30d || 0) + " 位議員 · " + (s.tickers30d || 0)
      + " 檔 · 中位申報延遲 <b>" + (s.medianLagDays != null ? s.medianLagDays + " 天" : "—") + "</b>（依法可至約45天，不是秒知道）<br>"
      + "近30天最多議員買進：" + esc(top(s.topBuys)) + "<br>"
      + "近30天最多議員賣出：" + esc(top(s.topSells)) + "<br>"
      + esc(snap.note || "") + "<br>來源：" + esc(snap.source || "") + "</div>";
    var items = (snap.items || []).filter(function (r) {
      if (state.filter === "buy" && !isBuy(r.type)) return false;
      if (state.filter === "sell" && !isSell(r.type)) return false;
      if (state.search) {
        var q = state.search.toUpperCase();
        if ((r.ticker + " " + r.member + " " + r.asset).toUpperCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    box.innerHTML = items.length ? items.slice(0, 60).map(cardHtml).join("")
      + (items.length > 60 ? '<div class="empty">只顯示前 60 筆（共 ' + items.length + ' 筆），用搜尋縮小範圍。</div>' : "")
      : '<div class="empty">沒有符合篩選的申報。</div>';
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
  var snapLoading = false;
  function loadSnap() {
    if (state.loaded || snapLoading) return;
    snapLoading = true;
    fetch("congress-snapshot.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { state.snap = j; state.loaded = true; if (state.fork === "congress") render(); })
      .catch(function () { state.loaded = true; if (state.fork === "congress") render(); });
  }
  function init() {
    var view = el("usView");
    if (!view || el("usForkBar")) return;
    var bar = document.createElement("div");
    bar.id = "usForkBar";
    bar.innerHTML = '<div class="filters" role="group" aria-label="美股分岔口">'
      + '<button type="button" data-usfork="scan" aria-pressed="true">美股掃描</button>'
      + '<button type="button" data-usfork="congress" aria-pressed="false">議員交易</button></div>'
      + '<p class="pool-info">分岔口：掃描給合格買點；議員交易看 STOCK Act 申報脈絡（延遲申報，不單獨跟單）。</p>';
    view.insertBefore(bar, view.firstChild);
    var pane = document.createElement("div");
    pane.id = "congressPane"; pane.hidden = true;
    pane.innerHTML = '<section class="reco" aria-label="議員交易申報專區">'
      + '<div class="reco-head"><h2>議員交易</h2><span class="reco-badge">申報延遲 · 不單獨跟單</span></div>'
      + '<div id="congressMeta"></div></section>'
      + '<div class="searchrow"><input id="congressSearchInput" type="search" placeholder="搜尋代號或議員，如 NVDA、Salazar" aria-label="搜尋議員交易"></div>'
      + '<div class="filters" role="group" aria-label="議員交易篩選">'
      + '<button type="button" data-congressfilter="all" aria-pressed="true">全部</button>'
      + '<button type="button" data-congressfilter="buy" aria-pressed="false">買進申報</button>'
      + '<button type="button" data-congressfilter="sell" aria-pressed="false">賣出申報</button></div>'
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
  window.DHCongress = { _state: state, _conclusion: conclusion, _setFork: setFork };
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function(){idle(init);});
  else idle(init);
})();
