"use strict";
/* 即時新聞多查證 + 市場論壇情緒（加密/山寨、股票、外匯、台股）
   新聞：後台 publish_news.mjs 彙整 44 個公開 RSS feed 做多源聚類查證快照
        （同出版商多 feed 如 CNBC/Investing 查證只算一源，實際成功/失敗源數以快照 sourcesOk/sourcesFail 為準）
        （瀏覽器直連 RSS 多被 CORS 擋），本檔抓 news-snapshot.json。
   論壇即時：Lemmy（cryptocurrency/wallstreetbets/stocks/economics）+
        Hacker News + 恐懼貪婪指數 + CoinGecko 熱門幣，瀏覽器直連。
   用於思考預測：只給方向結論與風險提醒，不加分、不放寬門檻；
   單源消息=未查證不追，論壇極端亢奮/恐慌=反向風險提醒。
   情緒為標題關鍵字估計，不是事實查核、不保證漲跌。 */
(function () {
  var BULL = ["surge","soar","rally","jump","gain","rise","bullish","breakout","record high","all-time high","approval","approved","inflow","adoption","beat","strong","growth","rebound","recover","higher","climb","moon","buy the dip","上漲","大漲","創新高","利多","買超","突破","流入","反彈","走強"];
  var BEAR = ["crash","plunge","drop","fall","decline","bearish","selloff","hack","exploit","lawsuit","ban","liquidation","outflow","downgrade","miss","weak","recession","default","fraud","scam","lower","slide","slump","tumble","warn","theft","breach","fear","tariff","下跌","大跌","利空","賣超","跌破","駭客","訴訟","流出","衰退","走弱"];
  var MARKETS = { crypto: "加密/山寨", stocks: "股票", forex: "外匯", tw: "台股", world: "全球" };
  var state = { snap: null, forum: [], forumScore: {}, fng: null, trending: [], filter: "all", loadedAt: 0, errors: [] };

  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function sentOf(title) {
    /* ASCII 詞用邊界比對：against≠gain、bank≠ban、missing≠miss；
       中文詞無邊界概念維持子字串。否定前綴取消該詞計分。 */
    var t = " " + String(title || "").toLowerCase() + " ", s = 0;
    function hit(w) {
      if (/^[a-z0-9 -]+$/.test(w)) {
        var re = new RegExp("(?:^|[^a-z0-9])(not |no |never |without )?" +
          w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![a-z0-9])");
        var m = t.match(re);
        return m && !m[1];
      }
      return t.indexOf(w) >= 0;
    }
    BULL.forEach(function (w) { if (hit(w)) s++; });
    BEAR.forEach(function (w) { if (hit(w)) s--; });
    return clamp(s, -3, 3);
  }
  function fin(v){return typeof v==="number"&&Number.isFinite(v)?v:null;}
  function snapFresh() {
    var t=state.snap&&state.snap.generatedAt;
    return typeof t==="number"&&Number.isFinite(t)&&t>0
      &&t<=Date.now()+60000&&Date.now()-t<=5*3600e3;
  }
  function label(score) {
    if (fin(score)==null) return "無資料";
    return score >= 35 ? "偏多" : score >= 12 ? "微偏多" : score <= -35 ? "偏空" : score <= -12 ? "微偏空" : "中性";
  }
  function taipei(ts) {
    if (fin(ts)==null||ts<=0||ts>8640000000000000) return "時間不明";
    try { return new Date(ts).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23" }); }
    catch (e) { return "時間不明"; } /* 不退回裝置時區冒充 UTC+8 */
  }
  function ageText(ts) {
    if (fin(ts)==null||ts<=0||ts>Date.now()+60000) return "時間異常";
    var m = Math.floor(Math.max(0, Date.now() - ts) / 60000); /* 向下取整，未來不顯示負分鐘 */
    return m < 1 ? "剛剛" : m < 60 ? m + " 分鐘前" : m < 1440 ? Math.floor(m / 60) + " 小時前" : Math.floor(m / 1440) + " 天前";
  }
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
    var stale = state.snap && !snapFresh();
    var score = null, basis = "";
    /* 逾5小時快照不計分（防假標示） */
    if (stale) news = null;
    var newsScore = news ? fin(news.score) : null;
    var forumScore = fin(forum);
    if (newsScore!=null&&(newsScore<-100||newsScore>100)) newsScore=null;
    if (forumScore!=null&&(forumScore<-100||forumScore>100)) forumScore=null;
    if (newsScore != null && forumScore != null) { score = Math.trunc(newsScore * 0.7 + forumScore * 0.3); basis = "新聞查證 70%＋論壇 30%"; }
    else if (newsScore != null) { score = Math.trunc(newsScore); basis = "僅新聞查證（論壇缺失）"; }
    else if (forumScore != null) { score = Math.trunc(forumScore); basis = "僅論壇情緒（新聞快照缺失）"; }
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
    if (typeof sym !== "string" || !sym) sym = "未知幣";
    if (!state.snap) return "新聞查證載入中或快照缺失，本步不補假、不影響原門檻。";
    if (!snapFresh()) return "新聞快照過期/時間異常（快照 " + taipei(state.snap.generatedAt) + "），本步停用不採用舊新聞、不拿舊情緒背書或否決。";
    var b = state.snap.bySym ? state.snap.bySym[sym] : null;
    var mkt = marketConclusion("crypto");
    var trend = state.trending.indexOf(sym) >= 0 ? "；CoinGecko 熱門搜尋榜上有名（散戶關注升溫，追高防出貨）" : "";
    if (!b || !Number.isInteger(b.count) || b.count<=0
        || fin(b.sent)==null || b.sent<-100 || b.sent>100
        || !Number.isInteger(b.verified) || b.verified<0)
      return sym + " 近 48 小時無新聞提及（" + (Array.isArray(state.snap.sourcesOk) ? state.snap.sourcesOk : []).length + " 個來源池），無新聞催化也無利空；大盤新聞面" +
             mkt.label + (mkt.score != null ? "（" + mkt.score + "）" : "") + "。" + mkt.action + trend + "。";
    var verifiedTxt = b.verified >= 1 ? "其中 " + b.verified + " 個多方查證（≥3源跨≥2陣營）" : "無多方查證事件（雙源/單面/單源皆未算查證，見列表徽章，不可當進場理由）";
    var align = "";
    if (dir) {
      if (b.sent >= 20 && dir > 0) align = "新聞情緒與做多同向，是順風但不是加分理由，仍等技術確認";
      else if (b.sent <= -20 && dir < 0) align = "新聞情緒與做空同向，是順風但恐慌時不追空";
      else if (b.sent >= 20 && dir < 0) align = "⚠ 新聞偏多與做空方向衝突，逆新聞做空要等假突破/出貨確認";
      else if (b.sent <= -20 && dir > 0) align = "⚠ 新聞偏空與做多方向衝突，逆新聞做多要等止跌與賣流衰竭";
      else align = "新聞情緒中性，不支持也不反對本方向";
    }
    return sym + " 近 48 小時新聞事件 " + b.count + " 個、" + verifiedTxt + "，情緒 " + (Math.trunc(b.sent) > 0 ? "+" : "") + Math.trunc(b.sent) +
           "（" + label(b.sent) + "，標題關鍵字估計）。最新：" + (typeof b.latestTitle === "string" && b.latestTitle ? b.latestTitle : "—") +
           "（" + taipei(b.ts) + "）。" + align + trend + "。不加分不放寬門檻。";
  }
  function forMarket(market, dir, name) {
    var c = marketConclusion(market);
    if (c.score == null) return (typeof name === "string" && name ? name : MARKETS[market] || "市場") + "新聞/論壇資料不足，本步不補假、不影響原門檻。";
    var align = !dir ? "" : (c.score >= 20 && dir > 0) || (c.score <= -20 && dir < 0)
      ? "與本方向同向（順風，非加分理由）"
      : (c.score >= 20 && dir < 0) || (c.score <= -20 && dir > 0)
      ? "⚠ 與本方向衝突，逆新聞面操作降倉等確認" : "中性，不支持也不反對";
    var nn = c.news, cnt = function (x) { return Number.isInteger(x) && x >= 0 ? x : "缺失"; };
    var v = nn ? "多方查證事件 " + cnt(nn.verified) + "/" + cnt(nn.clusters) + "（" + cnt(nn.sources) + " 源、" + cnt(nn.count) + " 則）" : "新聞快照缺失";
    return MARKETS[market] + "新聞面" + c.label + "（" + c.score + "，" + c.basis + "；" + v + "）。" + align + "。" + c.action + "。";
  }

  function render() {
    var sum = document.getElementById("newsSummary"), body = document.getElementById("newsBody");
    if (!sum || !body) return;
    var concl = ["crypto", "stocks", "forex", "tw", "world"].map(marketConclusion);
    sum.textContent = concl.map(function (c) {
      return MARKETS[c.market] + c.label + (c.score != null ? " " + c.score : ""); }).join(" · ") +
      (state.fng ? " · 恐懼貪婪 " + state.fng.value : "");
    var html = '<div class="news-grid">' + concl.map(function (c) {
      var cls = c.score >= 12 ? "up" : c.score <= -12 ? "down" : "";
      return '<div class="news-mkt"><b>' + MARKETS[c.market] + '</b> <span class="mono ' + cls + '">' + c.label +
        (c.score != null ? " " + c.score : "") + '</span><div class="pool-info">' + esc(c.action) + '</div>' +
        '<div class="pool-info">' + esc(c.basis) + (c.news ? "；多方查證 " + (Number.isInteger(c.news.verified)?c.news.verified:"缺失") + "/" + (Number.isInteger(c.news.clusters)?c.news.clusters:"缺失") + " 事件 · " + (Number.isInteger(c.news.sources)?c.news.sources:"缺失") + " 源" : "") +
        (c.forum != null ? "；論壇 " + c.forum : "") + '</div></div>';
    }).join("") + "</div>";
    if (state.fng) html += '<p class="pool-info">恐懼貪婪指數 <b class="mono">' + esc(state.fng.value) + '</b>（' + esc(state.fng.cls) +
      '）' + (state.fng.value <= 20 ? "：極端恐慌區，歷史上常是分批觀察區但不保證反彈，不接刀等止跌" :
               state.fng.value >= 80 ? "：極端貪婪區，追高風險最高、莊家出貨溫床" : "：情緒未極端") + "</p>";
    if (state.trending.length) html += '<p class="pool-info">CoinGecko 熱門搜尋（散戶關注）：' +
      state.trending.map(esc).join("、") + "（熱門≠買點，防追高出貨）</p>";
    /* 查證新聞列表 */
    var clusters = (state.snap && Array.isArray(state.snap.clusters) ? state.snap.clusters : [])
      .filter(function (c) { return c && typeof c === "object" && c.title && MARKETS[c.market]; });
    var list = clusters.filter(function (c) { return state.filter === "all" || c.market === state.filter; }).slice(0, 14);
    html += '<div class="filters" role="group" aria-label="新聞市場篩選">' +
      [["all", "全部"], ["crypto", "加密/山寨"], ["stocks", "股票"], ["forex", "外匯"], ["tw", "台股"], ["world", "全球"]].map(function (f) {
        return '<button type="button" data-newsfilter="' + f[0] + '" aria-pressed="' + (state.filter === f[0]) + '">' + f[1] + "</button>";
      }).join("") + "</div>";
    if (state.snap && !snapFresh() && list.length)
      html += '<p class="pool-info">⚠ 新聞快照已過期，以下列表只作背景、不是即時新聞，不可當進場理由。</p>';
    html += list.length ? '<ul class="news-list">' + list.map(function (c) {
      var sc = Number.isInteger(c.sourceCount) && c.sourceCount >= 0 ? c.sourceCount : "缺失";
      var numNote = c.numbersCorroborated === false
        ? "；數字衝突·不可引用數字，只講方向" : "";
      var badge = (c.verified === "multi" ? '<span class="news-badge single">多方查證 ' + sc + "源·" + esc(Array.isArray(c.groups) ? c.groups.filter(function (g) { return typeof g === "string"; }).join("+") : "")
        : c.verified === "samecamp" ? '<span class="news-badge single">單面多源 ' + sc + "源（同陣營，未算查證）"
        : c.verified === "dual" ? '<span class="news-badge single">雙源（未達多方查證）'
        : '<span class="news-badge single">單源未查證') + numNote + "</span>";
      var scls = fin(c.sent) != null && c.sent > 0.3 ? "up" : fin(c.sent) != null && c.sent < -0.3 ? "down" : "";
      return "<li>" + badge + ' <span class="pool-info">' + MARKETS[c.market] + " · " + esc(Array.isArray(c.sources) ? (c.sources.filter(function (s) { return typeof s === "string" && s; }).join("/") || "來源缺失") : "來源缺失") +
        " · " + ageText(c.ts) + '</span> <span class="' + scls + '">' +
        (c.url ? '<a href="' + esc(/^https:\/\//i.test(c.url||'')?c.url:'#') + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(c.title) + '（新視窗開啟）">' + esc(c.title) + '<span aria-hidden="true">（新視窗）</span></a>' : esc(c.title)) +
        "</span>" + (Array.isArray(c.syms) && c.syms.length ? ' <span class="pool-info">' + c.syms.map(esc).join(" ") + "</span>" : "") + "</li>";
    }).join("") + "</ul>"
      : '<p class="pool-info">' + (!state.loadedAt ? "新聞快照載入中…"
          : !state.snap ? "新聞快照缺失（抓取失敗），fail-closed 不顯示假新聞；每 5 分鐘自動重試。"
          : "此市場目前暫無新聞事件（快照正常、無符合項目），不造假。") + "</p>";
    /* 論壇熱門貼文 */
    if (state.forum.length) {
      html += '<h3 style="margin:10px 0 4px;font-size:1em">市場論壇熱門貼文（即時）</h3><ul class="news-list">' +
        state.forum.slice(0, 10).map(function (p) {
          return '<li><span class="pool-info">' + esc(p.forum) + " · " + MARKETS[p.market] +  " · 熱度 " + Math.round(p.heat) + "</span> " +
            (p.url ? '<a href="' + esc(/^https:\/\//i.test(p.url||'')?p.url:'#') + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(p.title) + '（新視窗開啟）">' + esc(p.title) + '<span aria-hidden="true">（新視窗）</span></a>' : esc(p.title)) + "</li>";
        }).join("") + "</ul>";
    }
    html += '<p class="pool-info">更新 ' + taipei(state.loadedAt || Date.now()) + "（UTC+8）" +
      (state.snap ? "；新聞快照 " + taipei(state.snap.generatedAt) + "（" + ageText(state.snap.generatedAt) + (snapFresh() ? "，5小時窗內" : "，⚠逾 5 小時/時間異常已排除計分") + "）、" + (Array.isArray(state.snap.sourcesOk) ? state.snap.sourcesOk : []).length + " 源成功" +
        ((Array.isArray(state.snap.sourcesFail) ? state.snap.sourcesFail : []).length ? "、失敗 " + state.snap.sourcesFail.length + " 源" : "") : "；新聞快照缺失") +
      (state.errors.length ? "；即時源失敗：" + esc(state.errors.join("、")) : "") +
      "。新聞為第三方公開來源彙整、可能延遲或錯誤；情緒為標題關鍵字估計非事實查核，單源/雙源未達多方查證不當進場理由；不加分不放寬門檻。</p>";
    /* 無障礙二審：整區重建保留焦點序位 */
    var focusIdx=window.__dhA11y?window.__dhA11y.cap(body):-1;
    body.innerHTML = html;
    body.querySelectorAll("[data-newsfilter]").forEach(function (btn) {
      btn.addEventListener("click", function () { state.filter = btn.getAttribute("data-newsfilter"); render(); });
    });
    if (window.__dhA11y) window.__dhA11y.res(body,focusIdx);
  }

  function forumScoreCalc() {
    ["crypto", "stocks", "forex", "tw", "world"].forEach(function (m) {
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
                       heat: Math.max(0, (x.counts && x.counts.score || 0) + (x.counts && x.counts.comments || 0) * 2),
                       ts: parseTs(x.post.published) || null };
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
                       heat: Math.max(0, (h.points || 0) + (h.num_comments || 0) * 2),
                       ts: h.created_at_i ? h.created_at_i * 1000 : null };
            });
          }).catch(function () { state.errors.push("HN"); return []; }));
      });
    return Promise.all(jobs).then(function (parts) {
      state.forum = [].concat.apply([], parts)
        .filter(function (p) { return p.title && fin(p.ts)!=null
          && p.ts<=Date.now()+60000 && Date.now()-p.ts<=7*86400e3
          && fin(p.heat)!=null && p.heat>=0; })
        .sort(function (a, b) { return b.heat - a.heat; }).slice(0, 40);
      forumScoreCalc();
    });
  }

  var loading = false;
  function load() {
    if (loading) return Promise.resolve(); /* interval+visibility 併發會重複抓取/錯誤洗版 */
    loading = true;
    state.errors = [];
    var jobs = [
      fetchJSON("news-snapshot.json?t=" + Date.now()).then(function (j) { if (!j || j.version !== 1 || (j.status !== "ok" && j.status !== "partial")) { state.snap = null; throw new Error("news contract"); } state.snap = j; })
        .catch(function () { state.errors.push("新聞快照"); }),
      fetchJSON("https://api.alternative.me/fng/?limit=1").then(function (j) {
        var d = j.data && j.data[0];
        var v = d && typeof d.value==="string" && /^\d+(\.\d+)?$/.test(d.value.trim())
          ? Number(d.value) : null;
        var ts = d ? Number(d.timestamp)*1000 : null;
        if (v!=null&&v>=0&&v<=100&&Number.isFinite(ts)&&ts>0
            &&ts<=Date.now()+60000&&Date.now()-ts<=48*3600e3)
          state.fng = { value: v, cls: typeof d.value_classification === "string" ? d.value_classification : "分類缺失" };
      }).catch(function () { state.errors.push("恐懼貪婪"); }),
      loadForum()
    ];
    /* CoinGecko 熱門：15 分鐘快取防限流 */
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem("dh-trending") || "null"); } catch (e) {}
    if (cached && typeof cached.t==="number"&&Number.isFinite(cached.t)
        &&cached.t<=Date.now()+60000&&Date.now()-cached.t < 15 * 60000
        &&Array.isArray(cached.list)) state.trending = cached.list;
    else jobs.push(fetchJSON("https://api.coingecko.com/api/v3/search/trending").then(function (j) {
      state.trending = (j.coins || []).map(function (c) { return c.item && c.item.symbol; }).filter(Boolean);
      try { localStorage.setItem("dh-trending", JSON.stringify({ t: Date.now(), list: state.trending })); } catch (e) {}
    }).catch(function () { state.errors.push("CoinGecko 熱門"); }));
    return Promise.all(jobs).then(function () {
      state.loadedAt = Date.now(); render();
      try { document.dispatchEvent(new CustomEvent("dh-news")); } catch (e) {}
    }).catch(function () {
      /* 論壇彙整/渲染 throw 不能讓 loading 永遠卡住（之後每5分鐘與回前景全被擋） */
      state.loadedAt = Date.now();
      state.errors.push("新聞面板更新失敗");
      var body = document.getElementById("newsBody");
      if (body) body.innerHTML = '<p class="pool-info">新聞面板更新失敗，fail-closed 不顯示舊新聞冒充即時；每 5 分鐘自動重試。</p>';
    }).finally(function () { loading = false; });
  }

  window.DHNews = { forSym: forSym, forMarket: forMarket, marketConclusion: marketConclusion,
                    _state: state, _sentOf: sentOf, _label: label, _render: render };
  function start() {
    if (!document.getElementById("newsBody")) return;
    render();
    setTimeout(load, 1200);                 /* 不擋首輪掃描 */
    setInterval(function () { if (!document.hidden) load(); }, 5 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="news-snapshot.json"||e.detail.file==="forums-snapshot.json"){load();}}); /* 背景分頁不抓，回前景由 visibilitychange 補 */           /* 每 5 分鐘即時更新 */
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && Date.now() - state.loadedAt > 5 * 60000) load();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
