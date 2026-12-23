"use strict";
/* 即時新聞多查證 + 市場論壇情緒（加密/山寨、股票、外匯、台股）
   新聞：後台 publish_news.mjs 彙整 30 家公開 RSS 做多源聚類查證快照
        （瀏覽器直連 RSS 多被 CORS 擋），本檔抓 news-snapshot.json。
   論壇即時：Lemmy（cryptocurrency/wallstreetbets/stocks/economics）+
        Hacker News + 恐懼貪婪指數 + CoinGecko 熱門幣，瀏覽器直連。
   用於思考預測：只給方向結論與風險提醒，不加分、不放寬門檻；
   單源消息=未查證不追，論壇極端亢奮/恐慌=反向風險提醒。
   情緒為標題關鍵字估計，不是事實查核、不保證漲跌。 */
(function () {
  var BULL = ["surge","soar","rally","jump","gain","rise","bullish","breakout","record high","all-time high","approval","approved","inflow","adoption","beat","strong","growth","rebound","recover","higher","climb","moon","buy the dip","上漲","大漲","創新高","利多","買超","突破","流入","反彈","走強"];
  var BEAR = ["crash","plunge","drop","fall","decline","bearish","selloff","hack","exploit","lawsuit","ban","liquidation","outflow","downgrade","miss","weak","recession","default","fraud","scam","lower","slide","slump","tumble","warn","theft","breach","fear","tariff","下跌","大跌","利空","賣超","跌破","駭客","訴訟","流出","衰退","走弱"];
  var MARKETS = { crypto: "加密/山寨", stocks: "股票", forex: "外匯", tw: "台股" };
  var state = { snap: null, forum: [], forumScore: {}, fng: null, trending: [], filter: "all", loadedAt: 0, errors: [] };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function sentOf(title) {
    var t = " " + String(title || "").toLowerCase() + " ", s = 0;
    BULL.forEach(function (w) { if (t.indexOf(w) >= 0) s++; });
    BEAR.forEach(function (w) { if (t.indexOf(w) >= 0) s--; });
    return clamp(s, -3, 3);
  }
  function label(score) {
    if (score == null) return "無資料";
    return score >= 35 ? "偏多" : score >= 12 ? "微偏多" : score <= -35 ? "偏空" : score <= -12 ? "微偏空" : "中性";
  }
  function taipei(ts) {
    if (!ts) return "時間不明";
    try { return new Date(ts).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }); }
    catch (e) { return new Date(ts).toLocaleString(); }
  }
  function ageText(ts) {
    if (!ts) return "";
    var m = Math.max(0, Math.round((Date.now() - ts) / 60000));
    return m < 60 ? m + " 分鐘前" : m < 1440 ? Math.round(m / 60) + " 小時前" : Math.round(m / 1440) + " 天前";
  }
  function fetchJSON(url, ms) {
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 12000) : null;
    return fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .finally(function () { if (timer) clearTimeout(timer); });
  }

  /* 市場綜合結論：新聞查證分數 70% + 論壇情緒 30%（缺一邊用另一邊並標示） */
  function marketConclusion(market) {
    var news = state.snap && state.snap.markets ? state.snap.markets[market] : null;
    var forum = state.forumScore[market];
    var stale = state.snap && Date.now() - state.snap.generatedAt > 5 * 3600e3; /* 與守衛同窗：每小時產生、約4小時推送+延遲 */
    var score = null, basis = "";
    /* 逾5小時新聞快照不計入分數（舊版只寫「權重降低」但分數未降，是假標示） */
    if (stale) news = null;
    if (news && news.score != null && forum != null) { score = Math.round(news.score * 0.7 + forum * 0.3); basis = "新聞查證 70%＋論壇 30%"; }
    else if (news && news.score != null) { score = news.score; basis = "僅新聞查證（論壇缺失）"; }
    else if (forum != null) { score = forum; basis = "僅論壇情緒（新聞快照缺失）"; }
    var action = score == null ? "資料不足，不用新聞改方向"
      : score >= 35 ? "新聞面順風，但亢奮時不追高、等回踩"
      : score >= 12 ? "新聞面微順風，方向以技術訊號為主"
      : score <= -35 ? "新聞面逆風/恐慌，追多降倉、等止跌確認"
      : score <= -12 ? "新聞面微逆風，進場更嚴格等確認"
      : "新聞面中性，不構成進出場理由";
    if (stale) action += "；⚠ 新聞快照已逾 5 小時過期，已排除計分、只當背景（快照 " + taipei(state.snap.generatedAt) + "）";
    return { market: market, score: score, label: label(score), action: action, basis: basis,
             news: news, forum: forum, stale: !!stale, snapAt: state.snap ? state.snap.generatedAt : null };
  }

  /* 思考引擎用：單一幣種/標的新聞查證結論 */
  function forSym(sym, dir) {
    if (!state.snap) return "新聞查證載入中或快照缺失，本步不補假、不影響原門檻。";
    var staleH = (Date.now() - state.snap.generatedAt) / 3600e3;
    if (staleH > 5) return "新聞快照已逾 5 小時過期（快照 " + taipei(state.snap.generatedAt) + "），本步停用不採用舊新聞、不拿舊情緒背書或否決。";
    var b = state.snap.bySym ? state.snap.bySym[sym] : null;
    var mkt = marketConclusion("crypto");
    var trend = state.trending.indexOf(sym) >= 0 ? "；CoinGecko 熱門搜尋榜上有名（散戶關注升溫，追高防出貨）" : "";
    if (!b || !b.count)
      return sym + " 近 48 小時無新聞提及（" + (state.snap.sourcesOk || []).length + " 源查證池），無新聞催化也無利空；大盤新聞面" +
             mkt.label + (mkt.score != null ? "（" + mkt.score + "）" : "") + "。" + mkt.action + trend + "。";
    var verifiedTxt = b.verified >= 2 ? "其中 " + b.verified + " 個多源查證" :
                      b.verified === 1 ? "其中 1 個雙源查證、其餘單源" : "全部單源未查證（謠言風險，不可當進場理由）";
    var align = "";
    if (dir) {
      if (b.sent >= 20 && dir > 0) align = "新聞情緒與做多同向，是順風但不是加分理由，仍等技術確認";
      else if (b.sent <= -20 && dir < 0) align = "新聞情緒與做空同向，是順風但恐慌時不追空";
      else if (b.sent >= 20 && dir < 0) align = "⚠ 新聞偏多與做空方向衝突，逆新聞做空要等假突破/出貨確認";
      else if (b.sent <= -20 && dir > 0) align = "⚠ 新聞偏空與做多方向衝突，逆新聞做多要等止跌與賣流衰竭";
      else align = "新聞情緒中性，不支持也不反對本方向";
    }
    return sym + " 近 48 小時新聞事件 " + b.count + " 個、" + verifiedTxt + "，情緒 " + (b.sent >= 0 ? "+" : "") + b.sent +
           "（" + label(b.sent) + "，標題關鍵字估計）。最新：" + (b.latestTitle || "—") +
           "（" + taipei(b.ts) + "）。" + align + trend + "。不加分不放寬門檻。";
  }
  function forMarket(market, dir, name) {
    var c = marketConclusion(market);
    if (c.score == null) return (name || MARKETS[market]) + "新聞/論壇資料不足，本步不補假、不影響原門檻。";
    var align = !dir ? "" : (c.score >= 20 && dir > 0) || (c.score <= -20 && dir < 0)
      ? "與本方向同向（順風，非加分理由）"
      : (c.score >= 20 && dir < 0) || (c.score <= -20 && dir > 0)
      ? "⚠ 與本方向衝突，逆新聞面操作降倉等確認" : "中性，不支持也不反對";
    var v = c.news ? "查證事件 " + c.news.verified + "/" + c.news.clusters + "（" + c.news.sources + " 源、" + c.news.count + " 則）" : "新聞快照缺失";
    return MARKETS[market] + "新聞面" + c.label + "（" + c.score + "，" + c.basis + "；" + v + "）。" + align + "。" + c.action + "。";
  }

  function render() {
    var sum = document.getElementById("newsSummary"), body = document.getElementById("newsBody");
    if (!sum || !body) return;
    var concl = ["crypto", "stocks", "forex", "tw"].map(marketConclusion);
    sum.textContent = concl.map(function (c) {
      return MARKETS[c.market] + c.label + (c.score != null ? " " + c.score : ""); }).join(" · ") +
      (state.fng ? " · 恐懼貪婪 " + state.fng.value : "");
    var html = '<div class="news-grid">' + concl.map(function (c) {
      var cls = c.score >= 12 ? "up" : c.score <= -12 ? "down" : "";
      return '<div class="news-mkt"><b>' + MARKETS[c.market] + '</b> <span class="' + cls + '">' + c.label +
        (c.score != null ? " " + c.score : "") + '</span><div class="pool-info">' + esc(c.action) + '</div>' +
        '<div class="pool-info">' + esc(c.basis) + (c.news ? "；查證 " + c.news.verified + "/" + c.news.clusters + " 事件 · " + c.news.sources + " 源" : "") +
        (c.forum != null ? "；論壇 " + c.forum : "") + '</div></div>';
    }).join("") + "</div>";
    if (state.fng) html += '<p class="pool-info">恐懼貪婪指數 <b>' + esc(state.fng.value) + '</b>（' + esc(state.fng.cls) +
      '）' + (state.fng.value <= 20 ? "：極端恐慌區，歷史上常是分批觀察區但不保證反彈，不接刀等止跌" :
               state.fng.value >= 80 ? "：極端貪婪區，追高風險最高、莊家出貨溫床" : "：情緒未極端") + "</p>";
    if (state.trending.length) html += '<p class="pool-info">CoinGecko 熱門搜尋（散戶關注）：' +
      state.trending.map(esc).join("、") + "（熱門≠買點，防追高出貨）</p>";
    /* 查證新聞列表 */
    var clusters = (state.snap && state.snap.clusters) || [];
    var list = clusters.filter(function (c) { return state.filter === "all" || c.market === state.filter; }).slice(0, 14);
    html += '<div class="filters" role="group" aria-label="新聞市場篩選">' +
      [["all", "全部"], ["crypto", "加密/山寨"], ["stocks", "股票"], ["forex", "外匯"], ["tw", "台股"]].map(function (f) {
        return '<button type="button" data-newsfilter="' + f[0] + '" aria-pressed="' + (state.filter === f[0]) + '">' + f[1] + "</button>";
      }).join("") + "</div>";
    html += list.length ? '<ul class="news-list">' + list.map(function (c) {
      var badge = c.verified === "multi" ? '<span class="news-badge multi">多方查證 ' + c.sourceCount + "源·" + (c.groups ? c.groups.join("+") : "") + "</span>"
        : c.verified === "samecamp" ? '<span class="news-badge dual">單面多源 ' + c.sourceCount + "源（同陣營，未算查證）</span>"
        : c.verified === "dual" ? '<span class="news-badge dual">雙源查證</span>'
        : '<span class="news-badge single">單源未查證</span>';
      var scls = c.sent > 0.3 ? "up" : c.sent < -0.3 ? "down" : "";
      return "<li>" + badge + ' <span class="pool-info">' + MARKETS[c.market] + " · " + esc(c.sources.join("/")) +
        " · " + ageText(c.ts) + '</span> <span class="' + scls + '">' +
        (c.url ? '<a href="' + esc(/^https?:\/\//i.test(c.url||'')?c.url:'#') + '" target="_blank" rel="noopener noreferrer">' + esc(c.title) + "</a>" : esc(c.title)) +
        "</span>" + (c.syms && c.syms.length ? ' <span class="pool-info">' + c.syms.map(esc).join(" ") + "</span>" : "") + "</li>";
    }).join("") + "</ul>"
      : '<p class="pool-info">新聞快照載入中或此市場暫無新聞…</p>';
    /* 論壇熱帖 */
    if (state.forum.length) {
      html += '<h4 style="margin:10px 0 4px">市場論壇熱帖（即時）</h4><ul class="news-list">' +
        state.forum.slice(0, 10).map(function (p) {
          return '<li><span class="pool-info">' + esc(p.forum) + " · " + MARKETS[p.market] + " · 熱度 " + p.heat + "</span> " +
            (p.url ? '<a href="' + esc(/^https?:\/\//i.test(p.url||'')?p.url:'#') + '" target="_blank" rel="noopener noreferrer">' + esc(p.title) + "</a>" : esc(p.title)) + "</li>";
        }).join("") + "</ul>";
    }
    html += '<p class="pool-info">更新 ' + taipei(state.loadedAt || Date.now()) + "（UTC+8）" +
      (state.snap ? "；新聞快照 " + taipei(state.snap.generatedAt) + "（" + ageText(state.snap.generatedAt) + (Date.now()-state.snap.generatedAt>5*3600e3 ? "，⚠逾5小時過期已排除計分" : "，5小時窗內") + "）、" + (state.snap.sourcesOk || []).length + " 源成功" +
        ((state.snap.sourcesFail || []).length ? "、失敗 " + state.snap.sourcesFail.length + " 源" : "") : "；新聞快照缺失") +
      (state.errors.length ? "；即時源失敗：" + esc(state.errors.join("、")) : "") +
      "。情緒為標題關鍵字估計非事實查核；單源未查證不當進場理由；不加分不放寬門檻。</p>";
    body.innerHTML = html;
    body.querySelectorAll("[data-newsfilter]").forEach(function (btn) {
      btn.addEventListener("click", function () { state.filter = btn.getAttribute("data-newsfilter"); render(); });
    });
  }

  function forumScoreCalc() {
    ["crypto", "stocks", "forex", "tw"].forEach(function (m) {
      var posts = state.forum.filter(function (p) { return p.market === m; });
      if (!posts.length) { delete state.forumScore[m]; return; }
      var w = 0, s = 0;
      posts.forEach(function (p) { var ww = Math.log10(p.heat + 10); w += ww; s += ww * sentOf(p.title); });
      state.forumScore[m] = Math.round(clamp((w ? s / w : 0) * 45, -100, 100));
    });
  }

  function loadForum() {
    var jobs = [];
    [["cryptocurrency", "crypto"], ["wallstreetbets", "stocks"], ["stocks", "stocks"], ["economics", "forex"]]
      .forEach(function (cfg) {
        jobs.push(fetchJSON("https://lemmy.world/api/v3/post/list?community_name=" + cfg[0] + "&sort=Hot&limit=8")
          .then(function (j) {
            return (j.posts || []).map(function (x) {
              return { forum: "Lemmy r/" + cfg[0], market: cfg[1], title: x.post.name,
                       url: "https://lemmy.world/post/" + x.post.id,
                       heat: (x.counts && x.counts.score || 0) + (x.counts && x.counts.comments || 0) * 2,
                       ts: Date.parse(x.post.published) || null };
            });
          }).catch(function () { state.errors.push("Lemmy " + cfg[0]); return []; }));
      });
    [["bitcoin cryptocurrency ethereum", "crypto"], ["stock market fed inflation", "stocks"], ["forex dollar euro yen", "forex"]]
      .forEach(function (cfg) {
        var since = Math.floor(Date.now() / 1000) - 7 * 86400;
        jobs.push(fetchJSON("https://hn.algolia.com/api/v1/search?query=" + encodeURIComponent(cfg[0]) +
                            "&tags=story&hitsPerPage=8&numericFilters=created_at_i>" + since)
          .then(function (j) {
            return (j.hits || []).filter(function (h) { return h.title; }).map(function (h) {
              return { forum: "Hacker News", market: cfg[1], title: h.title,
                       url: h.url || ("https://news.ycombinator.com/item?id=" + h.objectID),
                       heat: (h.points || 0) + (h.num_comments || 0) * 2,
                       ts: h.created_at_i ? h.created_at_i * 1000 : null };
            });
          }).catch(function () { state.errors.push("HN"); return []; }));
      });
    return Promise.all(jobs).then(function (parts) {
      state.forum = [].concat.apply([], parts)
        .filter(function (p) { return p.title; })
        .sort(function (a, b) { return b.heat - a.heat; }).slice(0, 40);
      forumScoreCalc();
    });
  }

  function load() {
    state.errors = [];
    var jobs = [
      fetchJSON("news-snapshot.json?t=" + Date.now()).then(function (j) { state.snap = j; })
        .catch(function () { state.errors.push("新聞快照"); }),
      fetchJSON("https://api.alternative.me/fng/?limit=1").then(function (j) {
        var d = j.data && j.data[0];
        if (d) state.fng = { value: Number(d.value), cls: d.value_classification };
      }).catch(function () { state.errors.push("恐懼貪婪"); }),
      loadForum()
    ];
    /* CoinGecko 熱門：15 分鐘快取防限流 */
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem("dh-trending") || "null"); } catch (e) {}
    if (cached && Date.now() - cached.t < 15 * 60000) state.trending = cached.list || [];
    else jobs.push(fetchJSON("https://api.coingecko.com/api/v3/search/trending").then(function (j) {
      state.trending = (j.coins || []).map(function (c) { return c.item && c.item.symbol; }).filter(Boolean);
      try { localStorage.setItem("dh-trending", JSON.stringify({ t: Date.now(), list: state.trending })); } catch (e) {}
    }).catch(function () { state.errors.push("CoinGecko熱門"); }));
    return Promise.all(jobs).then(function () {
      state.loadedAt = Date.now(); render();
      try { document.dispatchEvent(new CustomEvent("dh-news")); } catch (e) {}
    });
  }

  window.DHNews = { forSym: forSym, forMarket: forMarket, marketConclusion: marketConclusion,
                    _state: state, _sentOf: sentOf, _label: label };
  function start() {
    if (!document.getElementById("newsBody")) return;
    render();
    setTimeout(load, 1200);                 /* 不擋首輪掃描 */
    setInterval(load, 5 * 60000);           /* 每 5 分鐘即時更新 */
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && Date.now() - state.loadedAt > 5 * 60000) load();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
