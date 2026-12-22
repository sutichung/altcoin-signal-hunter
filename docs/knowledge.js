"use strict";
/* 後台學習（盤勢/心理學/金融學）：讀 knowledge-snapshot.json，
   思考引擎引用；快照過期 >24h 停用誠實標示。不加分、不放寬門檻。 */
(function () {
  var snap = null, loaded = false;
  fetch("knowledge-snapshot.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { snap = j; loaded = true; })
    .catch(function () { loaded = true; });

  function fresh() {
    if (!snap) return false;
    return snap.generatedAt>0 && snap.generatedAt<=Date.now()+60000 && Date.now() - snap.generatedAt < 24 * 3600 * 1000 && snap.market && snap.learning;
  }
  function forItem(i) {
    if (!loaded) return "後台學習模組載入中，本步不補假、不影響原門檻。";
    if (!fresh()) return "後台學習快照過期（>24 小時）已停用，等下次後台學習更新；不拿舊盤勢判斷。";
    var m = snap.market, parts = [];
    parts.push("盤勢學習：" + m.phase + "（BTC 4H " + (m.regime === "long" ? "偏多" : m.regime === "short" ? "偏空" : "不明")
      + "，廣度 " + m.breadthPct + "% 偏多）");
    parts.push(snap.learning.lesson);
    /* 心理學：挑與本幣最相關的一條 */
    var psych = null;
    if (i && i.fundingRate != null && i.fundingRate >= 0.0005)
      psych = "心理學：本幣多頭擁擠，FOMO 追價與過度自信最常見，清算擠壓是主要風險";
    else if (i && i.fundingRate != null && i.fundingRate <= -0.0005)
      psych = "心理學：本幣空頭擁擠，確認偏誤讓空方忽略逼空燃料，追空風險報酬差";
    else if (i && i.rsi != null && i.rsi >= 75)
      psych = "心理學：RSI 過熱區，錨定舊高點追價是散戶常見錯誤，等回踩確認";
    else if (i && i.rsi != null && i.rsi <= 25)
      psych = "心理學：RSI 極低，恐慌與損失厭惡主導，賣壓可能過度但接刀需止跌結構";
    else if (snap.psychology && snap.psychology.length)
      psych = "心理學：" + snap.psychology[0];
    if (psych) parts.push(psych);
    /* 金融學：挑一條 */
    var fin = null;
    if (i && i.counterRegime) fin = "金融學：逆勢單要求更高風險溢價，門檻 +15 分且降倉，期望值不夠就不做";
    else if (i && i.costR != null && i.costR > 0.15) fin = "金融學：交易成本吃掉期望值（costR 過高），成本是確定損失、收益不確定";
    else if (snap.finance && snap.finance.length) fin = "金融學：" + snap.finance[0];
    if (fin) parts.push(fin);
    return parts.join("。") + "。（後台自動學習診斷，不加分不放寬門檻）";
  }
  window.DHKnowledge = { forItem: forItem };
})();
