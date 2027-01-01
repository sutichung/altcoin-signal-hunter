"use strict";
/* 分析摘要整合（2026-12-24）：只讀既有 snapshot，把結論一行放進
   既有面板，不新增分頁/模板、不改資料邏輯、不造假。
   抓不到顯示骨架；數字過期標時間。 */
(function () {
  function esc(s) {
    return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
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
  function fresh(obj, maxAgeMs) {
    var raw = obj && (obj.generatedAt ?? obj.generated_at ?? obj.generated_at_ms);
    var t = typeof raw==="string" ? parseTs(raw) : raw;
    return typeof t==="number"&&Number.isFinite(t)&&t>0
      &&t<=Date.now()+60000&&Date.now()-t<=maxAgeMs;
  }
  function fin(v){return typeof v==="number"&&Number.isFinite(v)?v:null;}
  var SNAP_VER = { "risk-snapshot.json": 1, "altcoin-context.json": 1,
    "calibration-snapshot.json": 2, "traders-snapshot.json": 2 };
  /* 同一輪 init 內同快照只抓一次（risk 總覽+大戶共用）：每輪清空，
     下一輪（15 分鐘/回前景）仍抓最新，不拿舊快照冒充現況。 */
  var roundCache = {};
  function get(url) {
    if (roundCache[url]) return roundCache[url];
    return roundCache[url] = fetch(url + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) {
        if (!j || j.version !== SNAP_VER[url]) throw new Error("snapshot contract");
        return j;
      });
  }
  function line(id, parent, before) {
    var el = document.getElementById(id);
    if (el) return el;
    el = document.createElement("div");
    el.id = id;
    el.className = "pool-info count";
    el.style.cssText = "margin:0 0 12px";
    el.innerHTML = '<div class="skeleton" aria-hidden="true" style="height:20px"></div>';
    if (before && before.parentNode === parent) parent.insertBefore(el, before);
    else parent.appendChild(el);
    return el;
  }

  /* 總覽：結論條下加恐懼貪婪＋BTC 市佔一行 */
  function overview() {
    var strip = document.getElementById("conclusionStrip");
    if (!strip || !strip.parentNode) return;
    var el = line("insightOverview", strip.parentNode, strip.nextSibling);
    Promise.allSettled([get("risk-snapshot.json"), get("altcoin-context.json")])
      .then(function (rs) {
        var parts = [];
        var risk = rs[0].status === "fulfilled" ? rs[0].value : null;
        var ctx = rs[1].status === "fulfilled" ? rs[1].value : null;
        var fg = fresh(risk,12*3600e3) ? risk.fear_greed : null;
        if (fg && fin(fg.value)!=null && fg.value>=0 && fg.value<=100) {
          var fgv = Math.round(fg.value);
          var fgl = fgv<=25?"極端恐懼":fgv<45?"恐懼":fgv<=55?"中性":fgv<75?"貪婪":"極端貪婪";
          parts.push("恐懼貪婪 " + fgv + "（" + fgl + "）"
            + (fgv <= 25 ? "不接刀" : fgv >= 75 ? "不追高" : "情緒中性區"));
        }
        var m = fresh(ctx,5*3600e3) ? ctx.market : null;
        if (m && fin(m.btcDominancePct)!=null && m.btcDominancePct>=0 && m.btcDominancePct<=100)
          parts.push("BTC 市佔 " + Number(m.btcDominancePct).toFixed(2) + "%"
            + (m.btcDominancePct >= 57 ? "偏高，山寨承壓"
              : m.btcDominancePct <= 50 ? "偏低，山寨有空間" : "中性"));
        if (m && fin(m.ethVsBtc24hPct)!=null && Math.abs(m.ethVsBtc24hPct)<=100)
          parts.push("ETH/BTC 24h " + (Number(m.ethVsBtc24hPct.toFixed(2)) === 0 ? "0.00"
            : (m.ethVsBtc24hPct >= 0 ? "+" : "") + Number(m.ethVsBtc24hPct).toFixed(2)) + "%");
        el.textContent = parts.length ? parts.join(" · ") + "（快照值，非即時；時間見各面板）"
          : "情緒與市佔資料暫缺，不補假數字";
      });
  }

  /* 量化：研究面板補多來源校準摘要與影子追蹤進度 */
  function quant(tries) {
    var panel = document.getElementById("researchPanel");
    if (!panel) { if (tries < 20) setTimeout(function () { quant(tries + 1); }, 500); return; }
    var host = panel.querySelector("div") || panel;
    var el = line("insightCalib", host, host.firstChild);
    get("calibration-snapshot.json").then(function (c) {
      if (!fresh(c,7*86400e3)) throw new Error("stale");
      var s = c.sources || {}, comb = c.combined || {};
      var sh = s.shadow_forward || {}, paper = s.paper || {}, oos = s.backtest_oos || {};
      var cnt = function (v) { return Number.isInteger(v) && v>=0 ? v : "—"; }; /* 缺失不回 0 冒充零樣本 */
      var txt = "<b>多來源校準</b>：紙上 n=" + cnt(paper.n)
        + " · 影子前向結算 n=" + cnt(sh.n) + "、追蹤中 " + cnt(sh.open) + " 筆"
        + " · 回測樣本外 n=" + cnt(oos.n)
        + (fin(oos.avg_net_r)!=null ? " 平均 " + (Number(oos.avg_net_r.toFixed(3)) === 0 ? "0.000"
            : (oos.avg_net_r >= 0 ? "+" : "") + Number(oos.avg_net_r).toFixed(3)) + "R" : "")
        + (fin(comb.win_rate_estimate)!=null&&comb.win_rate_estimate>=0&&comb.win_rate_estimate<=1
            &&fin(comb.weighted_n)!=null&&comb.weighted_n>=30
            &&Number.isInteger(comb.actual_n)&&comb.actual_n>=30
            ? "；綜合估計勝率約 " + ((comb.win_rate_estimate > 0.9995 && comb.win_rate_estimate < 1)
                || (comb.win_rate_estimate > 0 && comb.win_rate_estimate < 0.0005)
                ? (comb.win_rate_estimate * 100).toFixed(2) : (comb.win_rate_estimate * 100).toFixed(1))
              + "%（實際 n=" + comb.actual_n + " · 加權 n=" + (Number.isInteger(comb.weighted_n) ? comb.weighted_n : comb.weighted_n.toFixed(1)) + "，多來源綜合估計非實盤、不進門檻，歷史結果不代表未來）"
            : "；綜合樣本不足不給勝率%");
      el.innerHTML = txt;
    }).catch(function () {
      el.textContent = "多來源校準快照暫缺，不補假數字";
    });
  }

  /* 聰明錢：頂尖/大戶結論一行 */
  function smart() {
    var tv = document.getElementById("tradersView");
    var wv = document.getElementById("whaleView");
    if (tv) {
      var elT = line("insightTraders", tv, tv.firstChild);
      get("traders-snapshot.json").then(function (t) {
        var rows = fresh(t,6*3600e3) && Array.isArray(t.traders) ? t.traders : [];
        if (!rows.length) { elT.textContent = "頂尖交易員快照暫缺/過舊，不補假數字"; return; }
        var day = rows.filter(function (r) { return r && fin(r.dayPnl)!=null; });
        var month = rows.filter(function (r) { return r && fin(r.monthPnl)!=null; });
        var dayPos = day.filter(function (r) { return r.dayPnl > 0; }).length;
        var monthPos = month.filter(function (r) { return r.monthPnl > 0; }).length;
        elT.textContent = "頂尖結論：追蹤 " + rows.length + " 位，今日獲利 "
          + dayPos + "/" + day.length + " 位、近月獲利 " + monthPos + "/" + month.length + " 位"
          + (!day.length ? "，今日盈虧缺失不下結論"
            : dayPos * 2 < day.length ? "，頂尖今日多數虧損，行情難做不跟單"
            : dayPos * 2 === day.length ? "，頂尖今日多空各半，分歧不跟單"
            : "，頂尖今日多數獲利，仍不單獨跟單");
      }).catch(function () { elT.textContent = "頂尖交易員快照暫缺，不補假數字"; });
    }
    if (wv) {
      var elW = line("insightWhales", wv, wv.firstChild);
      get("risk-snapshot.json").then(function (r) {
        var whales = fresh(r,12*3600e3) && Array.isArray(r.whales) ? r.whales : [];
        if (!whales.length) { elW.textContent = "大戶錢包快照暫缺/過舊，不補假數字"; return; }
        var anomaly = whales.filter(function (w) { return w && w.anomaly===true; }).length;
        var complete = whales.every(function(w){
          return w&&fin(w.bigInUsd4h)!=null&&w.bigInUsd4h>=0
            &&fin(w.bigOutUsd4h)!=null&&w.bigOutUsd4h>=0&&!w.error
            &&w.transferScanOk!==false;
        });
        var bigIn = complete ? whales.reduce(function (a, w) { return a + w.bigInUsd4h; }, 0) : null;
        var bigOut = complete ? whales.reduce(function (a, w) { return a + w.bigOutUsd4h; }, 0) : null;
        elW.textContent = "大戶結論：觀測 " + whales.length + " 個公開標籤錢包，異常 "
          + anomaly + " 個，近 4 小時大額流入 "
          + (complete ? "$"+Math.round(bigIn / 1e6) + "M／流出 $" + Math.round(bigOut / 1e6) + "M" : "資料不完整")
          + (!complete ? "，不宣稱無異常"
            : bigIn > bigOut * 1.5 && bigIn > 1e7 ? "，交易所流入偏高留意賣壓不追多"
            : anomaly ? "，有異常異動只警告不做單" : "，無異常中性觀察");
      }).catch(function () { elW.textContent = "大戶錢包快照暫缺，不補假數字"; });
    }
  }

  var lastRun = 0;
  window.DHInsights = { _init: function () { init(); } }; /* selfheal 模組缺失偵測用 */
  function init() { lastRun = Date.now(); roundCache = {}; overview(); quant(0); smart(); }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && Date.now() - lastRun > 15 * 60000) init();
  });
  if (typeof setInterval === "function")
    setInterval(function () { if (!document.hidden && Date.now() - lastRun >= 15 * 60000) init(); }, 15 * 60000);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="risk-snapshot.json"||e.detail.file==="altcoin-context.json"||e.detail.file==="calibration-snapshot.json"||e.detail.file==="traders-snapshot.json"){init();}});
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
