"use strict";
/* 後台學習（盤勢/心理學/金融學）：讀 knowledge-snapshot.json，
   思考引擎引用；快照過期 >24h 停用誠實標示。不加分、不放寬門檻。 */
(function () {
  var snap = null, loaded = false, loadFailed = false, loading = false, lastLoadAt = 0;
  function load() {
    if (loading) return; loading = true; lastLoadAt = Date.now();
    var fetchOpts = { cache: "no-store" };
    try { fetchOpts.signal = AbortSignal.timeout(8000); } catch (e) { /* 舊瀏覽器靠 index 全域 fetch 守衛逾時 */ }
    fetch("knowledge-snapshot.json?t=" + Date.now(), fetchOpts)
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { if (!j || j.version !== 1) { snap = null; throw new Error("knowledge contract"); } snap = j; loaded = true; loadFailed = false; })
      .catch(function () { loaded = true; loadFailed = true; })
      .finally(function () { loading = false; });
  }
  load();
  /* 原本只抓一次：開站離線失敗或長開逾24h後永遠停用。回前景/恢復連線逾15分鐘重抓，
     失敗期間仍 fail-closed 明標缺失/過期，不拿舊盤勢判斷。 */
  function refreshStale() {
    if (!document.hidden && Date.now() - lastLoadAt > 15 * 60000) load();
  }
  document.addEventListener("visibilitychange", refreshStale);
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail.file==="knowledge-snapshot.json"){load();}});
  if (typeof window !== "undefined" && window.addEventListener)
    window.addEventListener("online", refreshStale);

  function fresh() {
    if (!snap) return false;
    return typeof snap.generatedAt==="number"&&Number.isFinite(snap.generatedAt)
      &&snap.generatedAt>0 && snap.generatedAt<=Date.now()+60000
      && Date.now() - snap.generatedAt < 24 * 3600 * 1000
      && snap.market && snap.learning
      /* 掃描本身也要新鮮：generatedAt 新但 scannedAt 舊一樣是舊盤勢 */
      && typeof snap.market.scannedAt==="number"&&Number.isFinite(snap.market.scannedAt)
      && snap.market.scannedAt>0 && snap.market.scannedAt<=Date.now()+60000
      && snap.market.scannedAt<=snap.generatedAt+60000 /* 掃描不可能晚於快照產生（未來容忍與全站一致60秒） */
      && Date.now() - snap.market.scannedAt < 24 * 3600 * 1000
      && (snap.psychology==null || (Array.isArray(snap.psychology)
            && snap.psychology.every(function(x){return typeof x==="string";})))
      && (snap.finance==null || (Array.isArray(snap.finance)
            && snap.finance.every(function(x){return typeof x==="string";})))
      && ["long","short","unknown"].includes(snap.market.regime)
      && (snap.market.breadthPct==null
        ||(typeof snap.market.breadthPct==="number"&&Number.isFinite(snap.market.breadthPct)
          &&snap.market.breadthPct>=0&&snap.market.breadthPct<=100))
      && typeof snap.market.phase==="string" && snap.market.phase.trim()
      && typeof snap.learning.lesson==="string" && snap.learning.lesson.trim();
  }
  function forItem(i) {
    if (!loaded) return "後台學習模組載入中，本步不補假、不影響原門檻。";
    if (!fresh()) return loadFailed || !snap
      ? "後台學習快照缺失（讀不到）已停用，等下次後台學習更新；不補假、不影響原門檻。"
      : "後台學習快照過期（>24 小時）已停用，等下次後台學習更新；不拿舊盤勢判斷。";
    var m = snap.market, parts = [];
    parts.push("盤勢學習：" + m.phase + "（BTC 4H " + (m.regime === "long" ? "偏多" : m.regime === "short" ? "偏空" : "不明")
      + "，廣度 " + (m.breadthPct==null?"缺失":Math.round(m.breadthPct*10)/10 + "% 偏多") + "）");
    parts.push(snap.learning.lesson);
    /* 心理學：挑與本幣最相關的一條 */
    var psych = null;
    if (i && typeof i.fundingRate==="number"&&Number.isFinite(i.fundingRate) && i.fundingRate >= 0.0005)
      psych = "心理學：本幣多頭擁擠，FOMO 追價與過度自信最常見，清算擠壓是主要風險";
    else if (i && typeof i.fundingRate==="number"&&Number.isFinite(i.fundingRate) && i.fundingRate <= -0.0005)
      psych = "心理學：本幣空頭擁擠，確認偏誤讓空方忽略逼空燃料，追空風險報酬差";
    else if (i && typeof i.rsi==="number"&&Number.isFinite(i.rsi)&&i.rsi>=0&&i.rsi<=100 && i.rsi >= 75)
      psych = "心理學：RSI 過熱區，錨定舊高點追價是散戶常見錯誤，等回踩確認";
    else if (i && typeof i.rsi==="number"&&Number.isFinite(i.rsi)&&i.rsi>=0&&i.rsi<=100 && i.rsi <= 25)
      psych = "心理學：RSI 極低，恐慌與損失厭惡主導，賣壓可能過度但接刀需止跌結構";
    else if (snap.psychology && snap.psychology.length)
      psych = "心理學：" + snap.psychology[0];
    if (psych) parts.push(psych);
    /* 金融學：挑一條 */
    var fin = null;
    if (i && i.counterRegime) fin = "金融學：逆勢單要求更高風險溢價，門檻 +15 分且降倉，期望值不夠就不做";
    else if (i && typeof i.costR==="number"&&Number.isFinite(i.costR) && i.costR > 0.15) fin = "金融學：交易成本吃掉期望值（costR 過高），成本是確定損失、收益不確定";
    else if (snap.finance && snap.finance.length) fin = "金融學：" + snap.finance[0];
    if (fin) parts.push(fin);
    return parts.join("。") + "。（後台自動學習診斷，不加分不放寬門檻、不保證獲利）";
  }
  window.DHKnowledge = { forItem: forItem };
})();
