"use strict";
/* 多 Agent 分析層（2026-12-22 使用者要求：全部分析與 AI agents 接入系統）
   架構：6 個專門 agent 分工投票 + 1 個協調者彙整，每幣給一個結論。
   - 技術 agent：分數/ADX/RSI/多週期
   - 莊家 agent：大戶指標/主動流/訂單簿/資金費擁擠（公開數據推估）
   - 新聞 agent：新聞查證+論壇綜合（DHNews，缺資料棄權）
   - 量化 agent：量比/區間位置/均值回歸風險
   - 風險 agent：否決原因/costR/逆勢/衝突（反對進場時投反向票）
   - 宏觀 agent：BTC 4H regime 順逆勢
   誠實邊界：瀏覽器端不能跑真 LLM agent（無金鑰、不能把金鑰放公開網頁），
   這是確定性規則型 agent 在手機本地即時運算；後端 quant/agents.py 同邏輯。
   Agent 不加分、不放寬門檻、不能把觀察升級成合格、不宣稱勝率；
   結論（可做/等觸發/不做）由硬門檻狀態決定，agent 只彙整共識與反對意見。 */
(function () {
  function vote(name, v, reason) {
    var label = v === 1 ? "偏多" : v === -1 ? "偏空" : v === 0 ? "中性" : "缺資料棄權";
    return { agent: name, vote: v, label: label, reason: reason };
  }
  function agentTechnical(i) {
    if (i.score == null || i.adx == null || i.rsi == null) return vote("技術", null, "分數/ADX/RSI 缺資料");
    if (Math.abs(i.score) < 20) return vote("技術", 0, "分數 " + i.score + " 證據弱，方向未形成");
    if (i.adx < 25) return vote("技術", 0, "分數 " + i.score + " 但 ADX " + i.adx.toFixed(0) + "<25 趨勢不夠強");
    return vote("技術", i.score > 0 ? 1 : -1,
      "分數 " + i.score + "、ADX " + i.adx.toFixed(0) + "、RSI " + i.rsi.toFixed(0) +
      (i.mtfLabel ? "、" + i.mtfLabel : ""));
  }
  function agentWhale(i) {
    var w = i.whale || {};
    var flow = (w.takerRatio != null && w.takerRatio > 0) ? (w.takerRatio - 1) / (w.takerRatio + 1) : null;
    var book = w.bookImbalance != null ? w.bookImbalance : null;
    var fr = i.fundingRate;
    if (i.whaleScore == null && flow == null && book == null && fr == null)
      return vote("莊家", null, "大戶/主動流/訂單簿/費率全缺");
    var s = 0, notes = [];
    if (i.whaleScore != null) { s += i.whaleScore / 50; notes.push("大戶指標 " + (i.whaleScore >= 0 ? "+" : "") + Math.round(i.whaleScore)); }
    if (flow != null) { s += flow; notes.push("主動流 " + (flow >= 0 ? "+" : "") + flow.toFixed(2)); }
    if (book != null) { s += book; notes.push("訂單簿 " + (book >= 0 ? "+" : "") + book.toFixed(2)); }
    if (fr != null) {
      notes.push("費率 " + (fr * 100).toFixed(3) + "%/8h");
      if (fr >= 0.0005) { s -= 0.3; notes.push("多頭擁擠，殺多風險"); }
      else if (fr <= -0.0005) { s += 0.3; notes.push("空頭擁擠，逼空燃料"); }
    }
    if (i.oiChangePct != null) notes.push("OI 6h " + (i.oiChangePct >= 0 ? "+" : "") + i.oiChangePct.toFixed(1) + "%");
    return vote("莊家", s >= 0.3 ? 1 : s <= -0.3 ? -1 : 0,
      notes.join("、") + "（公開數據推估，非真實倉位）");
  }
  function agentNews(i) {
    if (!window.DHNews || !DHNews.marketConclusion) return vote("新聞", null, "新聞模組未載入，不補假");
    var m = DHNews.marketConclusion("crypto");
    if (!m || m.score == null) return vote("新聞", null, "新聞快照缺失，不補假");
    return vote("新聞", m.score >= 20 ? 1 : m.score <= -20 ? -1 : 0,
      "大盤新聞查證+論壇綜合 " + (m.score >= 0 ? "+" : "") + m.score + "（" + m.label + "）" +
      (m.stale ? "，快照逾 5 小時已排除計分只當背景" : ""));
  }
  function agentQuant(i) {
    if (i.volRatio == null) return vote("量化", null, "量比缺資料");
    var pos = i.rangePos;
    var notes = ["量比 " + i.volRatio.toFixed(2) + "x"];
    if (pos != null) notes.push("區間位置 " + Math.round(pos * 100) + "%");
    if (pos != null && pos >= 0.92 && i.volRatio < 1.5)
      return vote("量化", -1, notes.join("、") + "，貼區間高點且量不足，追高/均值回歸風險");
    if (pos != null && pos <= 0.08 && i.volRatio < 1.5)
      return vote("量化", 1, notes.join("、") + "，貼區間低點且量不足，追空/反彈風險");
    if (i.volRatio < 1.2) return vote("量化", 0, notes.join("、") + "，縮量無確認");
    return vote("量化", i.score > 0 ? 1 : i.score < 0 ? -1 : 0,
      notes.join("、") + "，放量同向確認");
  }
  function agentRisk(i) {
    var cand = i.score > 0 ? 1 : i.score < 0 ? -1 : 0;
    if (i.status === "long" || i.status === "short" || i.status === "buy")
      return vote("風險", cand, "已過全部硬門檻，單筆風險上限 1%" +
        (i.costR != null ? "，costR " + i.costR.toFixed(3) : "") +
        (i.counterRegime ? "，逆勢單降倉" : ""));
    var blocks = [];
    if (i.conflicts && i.conflicts.length) blocks.push("證據衝突 " + i.conflicts.length + " 項");
    if (i.counterRegime) blocks.push("逆 BTC regime");
    if (i.costR != null && i.costR > 0.15) blocks.push("costR " + i.costR.toFixed(3) + ">0.15 成本過高");
    if (i.fundingRate != null && Math.abs(i.fundingRate) >= 0.0005) blocks.push("資金費擁擠");
    if (blocks.length)
      return vote("風險", cand ? -cand : 0, "否決中：" + blocks.join("、") + "，風險 agent 反對進場");
    return vote("風險", 0, "未合格但無重大否決，等證據形成");
  }
  function agentMacro(i) {
    if (i.marketRegime !== "long" && i.marketRegime !== "short")
      return vote("宏觀", null, "BTC 4H regime 未知，fail-closed");
    var v = i.marketRegime === "long" ? 1 : -1;
    var cand = i.score > 0 ? 1 : i.score < 0 ? -1 : 0;
    return vote("宏觀", v, "BTC 4H " + (v > 0 ? "偏多 risk-on" : "偏空 risk-off") +
      (cand === v ? "，本幣順勢" : cand ? "，本幣逆勢門檻 +15" : "，本幣無方向"));
  }
  function analyze(i) {
    var votes = [agentTechnical(i), agentWhale(i), agentNews(i),
                 agentQuant(i), agentRisk(i), agentMacro(i)];
    var cand = i.score > 0 ? 1 : i.score < 0 ? -1 : 0;
    var cast = votes.filter(function (v) { return v.vote === 1 || v.vote === -1; });
    var aligned = cast.filter(function (v) { return cand && v.vote === cand; });
    var opposed = cast.filter(function (v) { return cand && v.vote === -cand; });
    var verdict = (i.status === "long" || i.status === "short" || i.status === "buy") ? "可做單機會（已合格）"
      : i.trendStart ? "等觸發，現在不做" : "不做";
    var consensus = aligned.length + " 同向 / " + opposed.length + " 反對 / " +
      (votes.length - cast.length) + " 中性或棄權（共 " + votes.length + " agent）";
    var dissent = opposed.length
      ? opposed.map(function (v) { return v.agent + "：" + v.reason; }).join("；")
      : "無反對 agent";
    return { verdict: verdict, consensus: consensus, aligned: aligned.length,
             opposed: opposed.length, dissent: dissent, votes: votes };
  }
  function summaryText(i) {
    var a = analyze(i);
    return "多Agent彙整：" + a.verdict + "（" + a.consensus + "）。" +
      a.votes.map(function (v) { return v.agent + " " + v.label; }).join("、") +
      "。反對意見：" + a.dissent + "。規則型 agent 本地運算，不加分不放寬門檻、不宣稱勝率。";
  }
  window.DHAgents = { analyze: analyze, summaryText: summaryText };
})();
