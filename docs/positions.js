/* 我的倉位即時分析（零金鑰版）
   安全邊界：本檔不接受、不儲存任何 API 金鑰。倉位資料只存使用者手機 localStorage，
   不上傳。真唯讀 API 同步只能在後台跑（金鑰進 Secure Vault），見 POSITION-SYNC.md。
   即時價：手機直連 OKX 公開行情，失敗改 Binance/Bybit 公開行情；全失敗誠實標示。
   系統分數：讀後台 scan-snapshot.json（約4小時更新，標示時間），不補假。 */
(function () {
  "use strict";
  var KEY = "dh_my_positions";
  var timer = null;

  function load() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function save(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(n, d) { return n == null || !isFinite(n) ? "–" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d == null ? 6 : d }); }

  function fetchJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  /* 即時價 + 資金費：OKX 公開 -> Binance 公開 -> Bybit 公開（手機直連） */
  function liveQuote(sym) {
    return fetchJSON("https://www.okx.com/api/v5/market/ticker?instId=" + sym + "-USDT-SWAP")
      .then(function (j) {
        var d = j && j.data && j.data[0];
        if (!d || !isFinite(+d.last)) throw new Error("OKX 無資料");
        return { price: +d.last, src: "OKX" };
      })
      .catch(function () {
        return fetchJSON("https://fapi.binance.com/fapi/v1/ticker/price?symbol=" + sym + "USDT")
          .then(function (j) { return { price: +j.price, src: "Binance" }; });
      })
      .catch(function () {
        return fetchJSON("https://api.bybit.com/v5/market/tickers?category=linear&symbol=" + sym + "USDT")
          .then(function (j) {
            var d = j && j.result && j.result.list && j.result.list[0];
            if (!d) throw new Error("Bybit 無資料");
            return { price: +d.lastPrice, src: "Bybit", funding: +d.fundingRate };
          });
      });
  }
  function funding(sym) {
    return fetchJSON("https://www.okx.com/api/v5/public/funding-rate?instId=" + sym + "-USDT-SWAP")
      .then(function (j) { var d = j && j.data && j.data[0]; return d ? +d.fundingRate : null; })
      .catch(function () { return null; });
  }
  var snapCache = null, snapAt = 0;
  function scanSnapshot() {
    if (snapCache && Date.now() - snapAt < 300000) return Promise.resolve(snapCache);
    return fetchJSON("scan-snapshot.json").then(function (j) {
      snapCache = j; snapAt = Date.now(); return j;
    }).catch(function () { return null; });
  }
  function scoreOf(snap, sym) {
    if (!snap) return null;
    /* 真 bug 修復：scan-snapshot 結構是 boards.perp.items，舊版讀
       snap.items/coins/results 永遠 null，倉位分析從未用過系統分數。 */
    var items = (snap.boards && snap.boards.perp && snap.boards.perp.items) ||
                snap.items || snap.coins || snap.results || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if ((it.sym || it.symbol) === sym && isFinite(it.score)) return it;
    }
    return null;
  }
  function snapAgeMin(snap) {
    var at = snap && (snap.scannedAt || snap.generatedAt);
    return at > 0 ? Math.max(0, Math.round((Date.now() - at) / 60000)) : null;
  }

  /* 與後台 quant/positions.py 同邏輯：出掉/減倉/留但收緊止損/留 */
  function analyze(p, price, score, fund, scoreNote) {
    var dir = p.side === "long" ? 1 : -1;
    var pnlPct = dir * (price / p.entry - 1) * 100;
    var danger = 0, reasons = [];
    var liqDist = null;
    if (p.liq > 0) {
      liqDist = Math.abs(price / p.liq - 1) * 100;
      if (liqDist < 5) { danger += 3; reasons.push("離爆倉價只剩 " + liqDist.toFixed(1) + "%，極危險"); }
      else if (liqDist < 10) { danger += 2; reasons.push("離爆倉價 " + liqDist.toFixed(1) + "%，插針就爆"); }
      else if (liqDist < 20) { danger += 1; reasons.push("離爆倉價 " + liqDist.toFixed(1) + "%，偏近"); }
    }
    if (score != null) {
      var aligned = (score > 0) === (p.side === "long");
      if (!aligned && Math.abs(score) >= 35) { danger += 2; reasons.push("後台分數 " + score.toFixed(0) + "（後台定義門檻±35，非網站即時分數）與你的倉位反向，證據站在對面"); }
      else if (aligned && Math.abs(score) >= 35) reasons.push("後台分數 " + score.toFixed(0) + "（後台定義門檻±35）與倉位同向");
      else reasons.push("後台分數 " + score.toFixed(0) + "（後台定義門檻±35），證據不強");
    } else reasons.push(scoreNote || "後台掃描快照無此幣分數，不補假");
    if (fund != null) {
      if (p.side === "long" && fund >= 0.0005) { danger += 1; reasons.push("多頭擁擠，你在付資金費"); }
      if (p.side === "short" && fund <= -0.0005) { danger += 1; reasons.push("空頭擁擠，你在付資金費，逼空風險"); }
    }
    var verdict = danger >= 3 ? "出掉" : danger === 2 ? "減倉" : danger === 1 ? "留但收緊止損" : "留";
    return { pnlPct: pnlPct, liqDist: liqDist, verdict: verdict, reasons: reasons };
  }

  function cardHTML(p, q, snapItem, fund, snap) {
    var head = "<div class=\"reco-head\"><h2>" + esc(p.sym) + " " + (p.side === "long" ? "做多" : "做空") +
      "</h2><span class=\"reco-badge\">進場 " + fmt(p.entry) + (p.lev ? " · " + p.lev + "x" : "") + "</span></div>";
    if (!q) return "<section class=\"reco\">" + head +
      "<div class=\"reco-empty\">即時價抓不到（OKX/Binance/Bybit 公開行情全失敗），不補假價。稍後自動重試。</div>" +
      delBtn(p) + "</section>";
    var ageMin = snapAgeMin(snap);
    var staleSnap = ageMin == null || ageMin > 300; /* 5小時窗與守衛一致 */
    var score = (!staleSnap && snapItem) ? snapItem.score : null;
    var scoreNote = staleSnap
      ? "後台掃描快照已逾5小時（" + (ageMin == null ? "時間不明" : ageMin + " 分鐘前") + "）過期，不用舊後台分數判倉位"
      : null;
    var a = analyze(p, q.price, score, fund, scoreNote);
    var color = a.verdict === "出掉" ? "#F6465D" : a.verdict === "減倉" ? "#F59E0B" : "#10B981";
    return "<section class=\"reco\">" + head +
      "<div style=\"font-size:22px;font-weight:800;color:" + color + "\">結論：" + a.verdict + "</div>" +
      "<div>現價 " + fmt(q.price) + "（" + esc(q.src) + " 即時）· 浮動 " +
      (a.pnlPct >= 0 ? "+" : "") + a.pnlPct.toFixed(2) + "%" +
      (a.liqDist != null ? " · 離爆倉 " + a.liqDist.toFixed(1) + "%（爆倉價 " + fmt(p.liq) + "）" : " · 未填爆倉價") +
      "</div><ul style=\"margin:6px 0;padding-left:18px\">" +
      a.reasons.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>" +
      delBtn(p) + "</section>";
  }
  function delBtn(p) {
    return "<button type=\"button\" class=\"btn\" data-delpos=\"" + esc(p.id) + "\">刪除這筆倉位</button>";
  }

  function render() {
    var box = document.getElementById("posCards");
    if (!box) return;
    var list = load();
    if (!list.length) {
      box.innerHTML = "<div class=\"reco-empty\">還沒有倉位。在上方輸入幣種、方向、進場價（爆倉價選填），系統即時結合行情與掃描分數給出／留結論。資料只存這支手機，不上傳、不用金鑰。</div>";
      return;
    }
    box.innerHTML = "<div class=\"loading\">抓即時價分析中…</div>";
    scanSnapshot().then(function (snap) {
      return Promise.all(list.map(function (p) {
        return Promise.all([
          liveQuote(p.sym).catch(function () { return null; }),
          funding(p.sym)
        ]).then(function (r) { return cardHTML(p, r[0], scoreOf(snap, p.sym), r[1], snap); });
      })).then(function (cards) {
        box.innerHTML = cards.join("");
        box.querySelectorAll("[data-delpos]").forEach(function (b) {
          b.addEventListener("click", function () {
            save(load().filter(function (p) { return String(p.id) !== b.getAttribute("data-delpos"); }));
            render();
          });
        });
        var meta = document.getElementById("posMeta");
        if (meta) var ageM = snapAgeMin(snap);
        meta.textContent = "更新 " + new Date().toLocaleTimeString("zh-TW", { hour12: false }) +
          "（台北）· 每15秒刷新 · 後台分數（門檻±35定義）來自掃描快照" +
          (ageM == null ? "（時間不明）" : "（" + ageM + " 分鐘前" + (ageM > 300 ? "，⚠逾5小時過期不用" : "，5小時窗內") + "）");
      });
    });
  }

  function init() {
    var form = document.getElementById("posForm");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var sym = (document.getElementById("posSym").value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      var side = document.getElementById("posSide").value;
      var entry = parseFloat(document.getElementById("posEntry").value);
      var liq = parseFloat(document.getElementById("posLiq").value);
      var lev = parseFloat(document.getElementById("posLev").value);
      if (!sym || !isFinite(entry) || entry <= 0) { alert("幣種和進場價要填正確"); return; }
      var list = load();
      list.push({ id: Date.now(), sym: sym, side: side, entry: entry,
                  liq: isFinite(liq) && liq > 0 ? liq : null,
                  lev: isFinite(lev) && lev > 0 ? lev : null });
      save(list); form.reset(); render();
    });
    render();
    if (timer) clearInterval(timer);
    timer = setInterval(function () {
      var v = document.getElementById("posView");
      if (v && !v.hidden && !document.hidden) render();
    }, 15000);
  }
  window.DHPositions = { render: render, analyze: analyze, _scoreOf: scoreOf, _snapAgeMin: snapAgeMin };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
