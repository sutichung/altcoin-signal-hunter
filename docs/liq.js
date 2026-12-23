"use strict";
/* 爆倉地圖 + 資金費率異常推播（公開數據推估，給方向結論不是只列數字）
   爆倉地圖模型：OKX 即時價 + OI + 多空帳戶比 + 資金費率 + 近期實際爆倉樣本，
   以槓桿分層（100/50/25/10x）推估上下爆倉牆位置與金額，比較哪邊磁吸更強。
   誠實邊界：交易所不公開每個人倉位與槓桿，金額是模型推估不是真實掛單；
   結論是「哪邊槓桿容易被掃」的方向判斷，不是保證漲跌、不放寬訊號門檻。 */
(function () {
  var LEV_BUCKETS = [
    { lev: 100, dist: 0.006, w: 0.16 },
    { lev: 50, dist: 0.016, w: 0.28 },
    { lev: 25, dist: 0.036, w: 0.30 },
    { lev: 10, dist: 0.096, w: 0.26 }
  ];
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fmtUsd(v) {
    if (v == null || !isFinite(v)) return "—";
    if (Math.abs(v) >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (Math.abs(v) >= 1e3) return "$" + (v / 1e3).toFixed(0) + "K";
    return "$" + v.toFixed(0);
  }
  function fmtPx(v) {
    if (v == null || !isFinite(v)) return "—";
    return v >= 100 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 })
      : v >= 1 ? v.toFixed(3) : v.toPrecision(4);
  }

  /* 資金費率結論：正費率=多頭付費擁擠（擠壓偏空風險），負費率=空頭擁擠（逼空偏多） */
  function analyzeFunding(sym, funding, chg24) {
    if (funding == null || !isFinite(funding)) return null;
    var pct = (funding * 100).toFixed(4) + "%/8h";
    var zone = "neutral", dir = 0, label = "中性", action = "費率正常，不用因費率改方向";
    if (funding >= 0.001) { zone = "extreme-long"; dir = -2; label = "偏空風險（多頭極端擁擠）"; action = "不追多，等回踩或多頭擠壓掃完再看"; }
    else if (funding >= 0.0005) { zone = "crowded-long"; dir = -1; label = "微偏空（多頭擁擠）"; action = "追多要付高費率，進場等回踩"; }
    else if (funding <= -0.001) { zone = "extreme-short"; dir = 2; label = "偏多逼空（空頭極端擁擠）"; action = "不追空，空頭回補容易急拉"; }
    else if (funding <= -0.0005) { zone = "crowded-short"; dir = 1; label = "微偏多（空頭擁擠）"; action = "追空要付高費率，留意逼空"; }
    var extra = "";
    if (chg24 != null && isFinite(chg24)) {
      if (dir < 0 && chg24 < -2) extra = "價格已跌但多頭還在付費，套牢多頭未退，下殺擠壓風險更高";
      else if (dir < 0 && chg24 > 5) extra = "價格急漲＋多頭擁擠，追高最容易被反殺";
      else if (dir > 0 && chg24 > 2) extra = "價格已漲但空頭還在付費，逼空燃料還在";
      else if (dir > 0 && chg24 < -5) extra = "價格急跌＋空頭擁擠，追空最容易被急拉反殺";
    }
    return {
      sym: sym, funding: funding, zone: zone, dir: dir, label: label,
      text: sym + " 資金費率 " + pct + "，結論：" + label + "。" + action + (extra ? "。" + extra : "") + "。"
    };
  }

  /* 爆倉地圖結論：比較下方多頭爆倉牆 vs 上方空頭爆倉牆的磁吸強度（金額/距離） */
  function analyzeLiquidation(input) {
    var sym = input.sym, price = input.price;
    if (!price || !(price > 0)) return null;
    var oiUsd = input.oiUsd > 0 ? input.oiUsd : null;
    var ls = input.lsRatio > 0 ? input.lsRatio : null;
    var longShare = ls ? ls / (1 + ls) : 0.5;
    var shortShare = 1 - longShare;
    function clusters(side) {
      var share = side === "long" ? longShare : shortShare;
      return LEV_BUCKETS.map(function (b) {
        var px = side === "long" ? price * (1 - b.dist) : price * (1 + b.dist);
        var notional = oiUsd ? oiUsd * share * b.w : null;
        var relPct = share * b.w * 100; /* 佔 OI 模型比例，OI 缺失時用這個 */
        return { side: side, lev: b.lev, distPct: b.dist * 100, price: px, notional: notional, relPct: relPct,
                 magnet: (notional != null ? notional : relPct) / (b.dist * 100) };
      });
    }
    var down = clusters("long"), up = clusters("short");
    var magnetDown = down.reduce(function (a, c) { return a + c.magnet; }, 0);
    var magnetUp = up.reduce(function (a, c) { return a + c.magnet; }, 0);
    var imbalance = (magnetUp - magnetDown) / (magnetUp + magnetDown); /* >0 上方磁吸強=偏多 */
    var nearDown = down.filter(function (c) { return c.distPct <= 2; });
    var nearUp = up.filter(function (c) { return c.distPct <= 2; });
    function sumN(list) { return oiUsd ? list.reduce(function (a, c) { return a + c.notional; }, 0) : null; }
    var nearDownUsd = sumN(nearDown), nearUpUsd = sumN(nearUp);
    var nearDownPx = nearDown.length ? nearDown[nearDown.length - 1].price : price * 0.98;
    var nearUpPx = nearUp.length ? nearUp[nearUp.length - 1].price : price * 1.02;

    var score = imbalance * 70;
    var fund = analyzeFunding(sym, input.funding, input.chg24);
    if (fund) score += clamp(-input.funding / 0.001, -1, 1) * 20;
    var rl = input.recentLongLiqUsd, rs = input.recentShortLiqUsd;
    if (rl != null && rs != null && rl + rs > 0)
      score += (rs - rl) / (rl + rs) * 10; /* 近期空頭爆得多=逼空進行中偏多；多頭爆得多=下殺進行中偏空 */
    score = Math.round(clamp(score, -100, 100));

    var dir, label, action;
    if (score >= 18) { dir = 2; label = "偏多（上方空頭爆倉磁吸）"; action = "不追空；回踩不破下方爆倉牆上緣，方向以偏多看，急拉掃上方空頭是主劇本"; }
    else if (score >= 8) { dir = 1; label = "微偏多"; action = "上方爆倉牆略強，偏多但不追高，等回踩"; }
    else if (score <= -18) { dir = -2; label = "偏空風險（下方多頭爆倉磁吸）"; action = "不追多；價格容易被吸下去掃多頭槓桿，等下方爆倉區掃完或站回上方牆內再轉偏多"; }
    else if (score <= -8) { dir = -1; label = "微偏空"; action = "下方爆倉牆略強，追多保守，等回踩確認"; }
    else { dir = 0; label = "中性（雙邊都有爆倉牆）"; action = "哪邊先被突破掃牆，方向就往哪邊加速；突破前不預設方向"; }

    var stronger = magnetDown >= magnetUp ? "下方" : "上方";
    var ratio = Math.max(magnetDown, magnetUp) / Math.max(1e-9, Math.min(magnetDown, magnetUp));
    var conclusion = "結論：" + sym + " " + label + "（爆倉分數 " + (score >= 0 ? "+" : "") + score + "）。"
      + "現價下方 2% 內推估多頭爆倉 " + (nearDownUsd != null ? fmtUsd(nearDownUsd) : "約佔 OI " + nearDown.reduce(function(a,c){return a+c.relPct;},0).toFixed(1) + "%")
      + "（牆在 " + fmtPx(nearDownPx) + " 一帶），上方 2% 內空頭爆倉 "
      + (nearUpUsd != null ? fmtUsd(nearUpUsd) : "約佔 OI " + nearUp.reduce(function(a,c){return a+c.relPct;},0).toFixed(1) + "%")
      + "（牆在 " + fmtPx(nearUpPx) + " 一帶），" + stronger + "磁吸約強 " + ratio.toFixed(1) + " 倍。"
      + (fund && fund.zone !== "neutral" ? fund.text : "")
      + action + "。";
    return { sym: sym, price: price, oiUsd: oiUsd, lsRatio: ls, longShare: longShare,
             down: down, up: up, nearDownUsd: nearDownUsd, nearUpUsd: nearUpUsd,
             nearDownPx: nearDownPx, nearUpPx: nearUpPx, score: score, dir: dir,
             label: label, conclusion: conclusion, funding: fund,
             recentLongLiqUsd: rl != null ? rl : null, recentShortLiqUsd: rs != null ? rs : null };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { analyzeFunding: analyzeFunding, analyzeLiquidation: analyzeLiquidation };
    return;
  }

  /* ---------- 瀏覽器 UI：摺疊一行，展開才看地圖 ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  async function fetchJSON(url) {
    var urls = [url];
    if (url.indexOf("https://www.okx.com") === 0) urls.push(url.replace("https://www.okx.com", "https://openapi.okx.com"));
    if (url.indexOf("https://api.bybit.com") === 0) urls.push(url.replace("https://api.bybit.com", "https://api.bytick.com"));
    if (url.indexOf("https://fapi.binance.com") === 0) urls.push(url.replace("https://fapi.binance.com", "https://www.binance.com"));
    var lastErr;
    for (var i = 0; i < urls.length; i++) {
      var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, 8000);
      try {
        var r = await fetch(urls[i], { signal: ctrl.signal });
        if (!r.ok) throw new Error("HTTP " + r.status);
        return await r.json();
      } catch (e) { lastErr = e; } finally { clearTimeout(t); }
    }
    throw lastErr;
  }
  var cache = {}; /* sym -> {at, result} */
  async function loadLiq(sym) {
    if (cache[sym] && Date.now() - cache[sym].at < 120000) return cache[sym].result;
    var inst = sym + "-USDT-SWAP";
    var settled = await Promise.allSettled([
      fetchJSON("https://www.okx.com/api/v5/market/ticker?instId=" + inst),
      fetchJSON("https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=" + inst),
      fetchJSON("https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=" + sym + "&period=1H"),
      fetchJSON("https://www.okx.com/api/v5/public/funding-rate?instId=" + inst),
      fetchJSON("https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=" + inst),
      fetchJSON("https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&instFamily=" + sym + "-USDT&state=filled&limit=100")
    ]);
    function data(i) { return settled[i].status === "fulfilled" ? (settled[i].value.data || []) : []; }
    var tick = data(0)[0] || {};
    var price = parseFloat(tick.last || "");
    var open24 = parseFloat(tick.open24h || "");
    var oi = data(1)[0] || {};
    var lsRow = data(2)[0] || [];
    var fundRow = data(3)[0] || {};
    var spec = data(4)[0] || {};
    var ctVal = parseFloat(spec.ctVal || "");
    var recentLong = null, recentShort = null;
    var liqRows = data(5);
    if (liqRows.length && ctVal > 0) {
      recentLong = 0; recentShort = 0;
      var cutoff = Date.now() - 24 * 3600 * 1000;
      liqRows.forEach(function (row) {
        (row.details || []).forEach(function (d) {
          var ts = Number(d.ts || row.ts || 0);
          if (ts && ts < cutoff) return;
          var usd = parseFloat(d.sz || "0") * ctVal * parseFloat(d.bkPx || "0");
          if (!isFinite(usd) || usd <= 0) return;
          if (d.side === "sell") recentLong += usd;       /* 強制賣出=多頭爆倉 */
          else if (d.side === "buy") recentShort += usd;  /* 強制買入=空頭爆倉 */
        });
      });
    }
    var input = {
      sym: sym, price: price,
      oiUsd: parseFloat(oi.oiUsd || "") || null,
      lsRatio: parseFloat(lsRow[1] || "") || null,
      funding: parseFloat(fundRow.fundingRate || ""),
      chg24: price > 0 && open24 > 0 ? (price / open24 - 1) * 100 : null,
      recentLongLiqUsd: recentLong, recentShortLiqUsd: recentShort
    };
    var sourceNote = "OKX 手機直連";
    if (!(input.price > 0) || !input.oiUsd || !isFinite(input.funding)) {
      /* OKX 缺欄位 -> Bybit 手機直連補（後端常態封鎖，手機台灣 IP 直連官方雙網域）；
         再缺價格/費率 -> Binance premiumIndex 補。爆倉樣本無公開批量端點就不補假。 */
      try {
        var bj = await fetchJSON("https://api.bybit.com/v5/market/tickers?category=linear&symbol=" + sym + "USDT");
        var bt = ((bj.result && bj.result.list) || [])[0] || {};
        if (!(input.price > 0)) input.price = parseFloat(bt.lastPrice || "");
        if (!input.oiUsd) input.oiUsd = parseFloat(bt.openInterestValue || "") || null;
        if (!isFinite(input.funding)) input.funding = parseFloat(bt.fundingRate || "");
        if (input.chg24 == null && parseFloat(bt.prevPrice24h) > 0 && input.price > 0)
          input.chg24 = (input.price / parseFloat(bt.prevPrice24h) - 1) * 100;
        sourceNote += "＋Bybit 手機直連補抓";
        if (!input.lsRatio) {
          var aj = await fetchJSON("https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=" + sym + "USDT&period=1h&limit=1");
          var ar = ((aj.result && aj.result.list) || [])[0] || {};
          if (parseFloat(ar.buyRatio) > 0 && parseFloat(ar.sellRatio) > 0)
            input.lsRatio = parseFloat(ar.buyRatio) / parseFloat(ar.sellRatio);
        }
      } catch (e) { sourceNote += "；Bybit 手機直連失敗（" + String(e && e.message || e) + "）"; }
    }
    if (!(input.price > 0) || !isFinite(input.funding)) {
      try {
        var pj = await fetchJSON("https://fapi.binance.com/fapi/v1/premiumIndex?symbol=" + sym + "USDT");
        if (!(input.price > 0)) input.price = parseFloat(pj.markPrice || "");
        if (!isFinite(input.funding)) input.funding = parseFloat(pj.lastFundingRate || "");
        sourceNote += "＋Binance 手機直連補抓";
      } catch (e) { sourceNote += "；Binance 手機直連失敗（" + String(e && e.message || e) + "）"; }
    }
    var result = analyzeLiquidation(input);
    if (result) {
      result.at = Date.now(); result.sourceNote = sourceNote;
      cache[sym] = { at: result.at, result: result };
    }
    return result;
  }

  function barRow(c, maxN) {
    var val = c.notional != null ? c.notional : c.relPct;
    var w = maxN > 0 ? Math.max(2, val / maxN * 100) : 2;
    var cls = c.side === "short" ? "liq-up" : "liq-down";
    var amt = c.notional != null ? fmtUsd(c.notional) : c.relPct.toFixed(1) + "% OI";
    return '<div class="liq-row"><span class="liq-px mono">' + fmtPx(c.price) + '</span>'
      + '<span class="liq-bar"><i class="' + cls + '" style="width:' + w.toFixed(1) + '%"></i></span>'
      + '<span class="liq-amt mono">' + amt + '</span>'
      + '<span class="liq-lev">' + c.lev + 'x · ' + (c.side === "short" ? "+" : "-") + c.distPct.toFixed(1) + '%</span></div>';
  }
  function renderLiq(r) {
    var box = $("liqBody"), sum = $("liqSummary");
    if (!box) return;
    if (!r) { box.innerHTML = '<p class="pool-info">爆倉數據讀不到（OKX/Bybit/Binance 手機直連皆失敗），誠實標缺失 fail-closed，不補假數字，稍後自動重試。</p>'; return; }
    if (sum) sum.textContent = r.sym + " " + r.label + "（" + (r.score >= 0 ? "+" : "") + r.score + "）";
    var all = r.up.concat(r.down);
    var maxN = Math.max.apply(null, all.map(function (c) { return c.notional != null ? c.notional : c.relPct; }));
    var upRows = r.up.slice().reverse().map(function (c) { return barRow(c, maxN); }).join("");
    var downRows = r.down.map(function (c) { return barRow(c, maxN); }).join("");
    var recent = (r.recentLongLiqUsd != null)
      ? '<p class="pool-info">近期實際爆倉樣本（OKX 公開紀錄最近100筆）：多頭爆 ' + fmtUsd(r.recentLongLiqUsd) + ' · 空頭爆 ' + fmtUsd(r.recentShortLiqUsd) + '</p>' : "";
    box.innerHTML =
      '<p class="liq-conclusion">' + esc(r.conclusion) + '</p>'
      + '<div class="liq-map" aria-label="爆倉地圖">'
      + '<div class="liq-side">上方空頭爆倉牆（漲上去掃空頭，買盤燃料）</div>' + upRows
      + '<div class="liq-now mono">現價 ' + fmtPx(r.price) + (r.oiUsd ? ' · OI ' + fmtUsd(r.oiUsd) : '') + (r.lsRatio ? ' · 多空帳戶比 ' + r.lsRatio.toFixed(2) : '') + '</div>'
      + downRows
      + '<div class="liq-side">下方多頭爆倉牆（跌下去掃多頭，賣盤燃料）</div></div>'
      + recent
      + (r.sourceNote ? '<p class="pool-info">來源：' + esc(r.sourceNote) + ' · ' + esc(new Date(r.at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })) + '（後端缺失改手機直連補抓）</p>' : '')
      + '<p class="pool-info">推估模型：OI × 多空比 × 槓桿分層（100/50/25/10x），交易所不公開真實倉位，金額為估計；方向結論看哪邊磁吸強＋資金費率擁擠，不是保證漲跌。</p>';
  }
  function currentSym() { var s = $("liqSym"); return s && s.value ? s.value : "BTC"; }
  var loading = false;
  async function refreshLiq() {
    if (loading || document.hidden) return;
    loading = true;
    try { renderLiq(await loadLiq(currentSym())); }
    catch (e) { renderLiq(null); }
    finally { loading = false; }
  }
  function rebuildOptions() {
    var sel = $("liqSym"); if (!sel) return;
    var cur = sel.value || "BTC";
    var coins = ["BTC", "ETH", "SOL"];
    try {
      var prefs = window.__dhWatchPrefs ? window.__dhWatchPrefs() : null;
      if (prefs && Array.isArray(prefs.coins)) prefs.coins.forEach(function (c) { if (coins.indexOf(c) < 0) coins.push(c); });
    } catch (e) {}
    sel.innerHTML = coins.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join("");
    sel.value = coins.indexOf(cur) >= 0 ? cur : "BTC";
  }

  /* ---------- 資金費率異常推播：關注幣 + BTC/ETH/SOL，跨入異常區才推 ---------- */
  var fundBusy = false, fundLastAt = 0;
  function fundingEnabled() {
    try { var p = window.__dhWatchPrefs ? window.__dhWatchPrefs() : null; return !p || p.funding !== false; }
    catch (e) { return true; }
  }
  function handleFunding(sym, funding, chg24) {
    var a = analyzeFunding(sym, funding, chg24);
    if (!a) return;
    var zones = {};
    try { zones = JSON.parse(localStorage.getItem("dh_funding_zones") || "{}"); } catch (e) {}
    var prev = zones[sym];
    var now = Date.now();
    if (a.zone === "neutral") {
      if (prev) { delete zones[sym]; try { localStorage.setItem("dh_funding_zones", JSON.stringify(zones)); } catch (e) {} }
      return;
    }
    var isExtreme = a.zone.indexOf("extreme") === 0;
    var shouldPush = fundingEnabled() && (
      (prev && prev.zone !== a.zone) ||                 /* 升級/換邊 */
      (!prev && isExtreme) ||                            /* 首次就極端 */
      (prev && prev.zone === a.zone && isExtreme && now - prev.at > 8 * 3600 * 1000) /* 極端持續 8h 提醒一次 */
    );
    zones[sym] = { zone: a.zone, at: shouldPush || !prev ? now : prev.at };
    try { localStorage.setItem("dh_funding_zones", JSON.stringify(zones)); } catch (e) {}
    if (shouldPush && window.__dhLocalNotify)
      window.__dhLocalNotify("資金費率異常｜" + sym, a.text + "進場前看即時價位，不保證獲利。", "dh-funding-" + sym);
  }
  /* 掃描結果順帶檢查（有 fundingRate 的幣），只推關注幣與主流，避免洗版 */
  window.__dhOnFundingScan = function (market, items) {
    try {
      if (market !== "perp" || !Array.isArray(items)) return;
      var prefs = window.__dhWatchPrefs ? window.__dhWatchPrefs() : { coins: ["BTC"] };
      var wanted = ["BTC", "ETH", "SOL"].concat(prefs.coins || []);
      items.forEach(function (i) {
        if (wanted.indexOf(i.sym) >= 0 && i.fundingRate != null)
          handleFunding(i.sym, i.fundingRate, i.chg24);
      });
    } catch (e) {}
  };
  async function checkFunding() {
    if (fundBusy || document.hidden || Date.now() - fundLastAt < 5 * 60000) return;
    fundBusy = true; fundLastAt = Date.now();
    try {
      var prefs = window.__dhWatchPrefs ? window.__dhWatchPrefs() : { coins: ["BTC"] };
      var syms = ["BTC", "ETH", "SOL"];
      (prefs.coins || []).forEach(function (c) { if (syms.indexOf(c) < 0) syms.push(c); });
      syms = syms.slice(0, 12);
      await Promise.all(syms.map(async function (sym) {
        try {
          var pair = await Promise.all([
            fetchJSON("https://www.okx.com/api/v5/public/funding-rate?instId=" + sym + "-USDT-SWAP"),
            fetchJSON("https://www.okx.com/api/v5/market/ticker?instId=" + sym + "-USDT-SWAP")
          ]);
          var fr = parseFloat(((pair[0].data || [])[0] || {}).fundingRate || "");
          var tick = (pair[1].data || [])[0] || {};
          var last = parseFloat(tick.last || ""), open = parseFloat(tick.open24h || "");
          handleFunding(sym, fr, last > 0 && open > 0 ? (last / open - 1) * 100 : null);
        } catch (e) {}
      }));
    } finally { fundBusy = false; }
  }

  document.addEventListener("DOMContentLoaded", function () {
    rebuildOptions();
    var sel = $("liqSym");
    if (sel) sel.addEventListener("change", refreshLiq);
    var det = $("liqDetails");
    if (det) det.addEventListener("toggle", function () { if (det.open) { rebuildOptions(); refreshLiq(); } });
    refreshLiq();
    setTimeout(checkFunding, 3000);
    setInterval(function () { refreshLiq(); checkFunding(); }, 5 * 60000);
  });
})();
