"use strict";
/* 多 Agent 分析層（2026-12-22 使用者要求：全部分析與 AI agents 接入系統）
   架構：6 個專門 agent 分工投票 + 1 個協調者彙整，每幣給一個結論。
   - 技術 agent：分數/ADX/RSI/多週期
   - 莊家 agent：大戶指標/主動流/訂單簿/資金費擁擠（公開資料推估）
   - 新聞 agent：新聞查證+論壇綜合（DHNews，缺資料棄權）
   - 量化 agent：量比/區間位置/均值回歸風險
   - 風險 agent：否決原因/costR/逆勢/衝突（反對進場時投反向票）
   - 宏觀 agent：BTC 4H regime 順逆勢
   誠實邊界：瀏覽器端不能跑真 LLM agent（無金鑰、不能把金鑰放公開網頁），
   這是確定性規則型 agent 在手機本地即時運算；與後端同邏輯。
   Agent 不加分、不放寬門檻、不能把觀察升級成合格、不宣稱勝率；
   結論（可做/等觸發/不做）由硬門檻狀態決定，agent 只彙整共識與反對意見。 */
(function () {
  function fin(v){return typeof v==="number"&&Number.isFinite(v)?v:null;}
  function scoreOk(v){return fin(v)!=null&&v>=-100&&v<=100;}
  function candOf(i){return scoreOk(i.score)?(i.score>0?1:i.score<0?-1:0):0;}
  function blocksOf(i){
    var blocks=[];
    if (Array.isArray(i.conflicts)&&i.conflicts.length) blocks.push("證據衝突 "+i.conflicts.length+" 項");
    if (i.counterRegime) blocks.push("逆 BTC regime");
    if (fin(i.costR)!=null&&i.costR>0.15) blocks.push("costR "+(Math.ceil(i.costR*10000-1e-9)/10000).toFixed(4)+">0.15 成本過高");
    if (fin(i.fundingRate)!=null&&Math.abs(i.fundingRate)>=0.0005) blocks.push("資金費擁擠");
    return blocks;
  }
  /* 單一判定 verdict：存在時以 verdict 為準（validUntilMs 效期，不再
     analyzedAt 10 分鐘重判）；價位/方向/costR/blockers 由下方既有嚴格
     檢查把關，任一異常嚴者勝。回傳 true/false，null=無 verdict。 */
  function verdictQualifiedOk(i){
    if(!i||i.verdict==null)return null;
    var v=i.verdict,now=Date.now();
    return typeof v==="object"&&!Array.isArray(v)&&v.state==="qualified"
      &&(i.status==="long"||i.status==="short")&&v.direction===i.status
      &&Array.isArray(v.blockers)&&!v.blockers.length
      &&fin(v.validUntilMs)!=null&&v.validUntilMs>now&&v.validUntilMs<=now+3600000
      &&fin(v.decidedAtMs)!=null&&v.decidedAtMs>0&&v.decidedAtMs<=now+60000
      &&v.validUntilMs>=v.decidedAtMs&&v.validUntilMs-v.decidedAtMs<=1800000
      &&fin(v.score)!=null&&Math.abs(v.score)<=100&&fin(v.threshold)!=null
      &&v.threshold>=35&&v.threshold<=100
      &&(i.status==="long"?v.score>=v.threshold:v.score<=-v.threshold)
      &&fin(i.price)!=null&&i.price>0&&fin(i.threshold)!=null&&fin(i.costR)!=null;
  }
  function qualifiedOkOf(i){
    var vq=verdictQualifiedOk(i);if(vq===false)return false;
    // qualified status coexisting with veto evidence is corrupt:
    // never claim all hard gates passed
    if (Array.isArray(i.conflicts)&&i.conflicts.length) return false;
    /* 否決標記與合格並存不稱可做單（嚴者勝，與 isCryptoQualified 同口徑）：
       山寨/後台/四家守衛、莊家否決階段、現貨做空、非四家空清單 */
    if (i.altcoinGuard||i.backendGuard||i.tradeGate) return false;
    if ((i.status==="long"&&(i.mmPhaseCode==="suspected_distribution"||i.mmPhaseCode==="suspected_long_squeeze_distribution"))
        ||(i.status==="short"&&(i.mmPhaseCode==="suspected_accumulation"||i.mmPhaseCode==="suspected_short_squeeze"))) return false;
    if (i.market==="spot"&&i.status==="short") return false;
    if (Array.isArray(i.tradeExchanges)&&!i.tradeExchanges.length) return false;
    if (fin(i.costR)!=null&&(i.costR<=0||i.costR>(i.volatile===true?0.10:0.15))) return false;
    if (i.maxCostR!=null&&(fin(i.maxCostR)==null||i.maxCostR<=0
        ||(fin(i.costR)!=null&&i.costR>i.maxCostR))) return false;
    /* 分數未達門檻卻掛 long/short/buy＝假合格不一致（與 isCryptoQualified
       同口徑，門檻欄位存在時驗；缺欄位維持引擎 status 判定） */
    if (fin(i.threshold)!=null&&(i.threshold<35||i.threshold>100
        ||!scoreOk(i.score)||Math.abs(i.score)<i.threshold)) return false;
    if (i.watchReason) return false;
    if (vq!==true&&(fin(i.analyzedAt)==null||i.analyzedAt<=0||i.analyzedAt>Date.now()+60000
        ||Date.now()-i.analyzedAt>600000)) return false;
    var lv=[i.entryLow,i.entryHigh,i.sl,i.tp1,i.tp2];
    if (!lv.every(function(v){return fin(v)!=null&&v>0;})) return false;
    /* 現價欄位存在但已離開進場區逾 0.5R＝追價，不稱可做單（缺欄位信任引擎） */
    if (fin(i.price)!=null&&i.entryLow<=i.entryHigh
        &&(i.price<i.entryLow-0.5*Math.abs((i.entryLow+i.entryHigh)/2-i.sl)
          ||i.price>i.entryHigh+0.5*Math.abs((i.entryLow+i.entryHigh)/2-i.sl))) return false;
    if (i.status==="long"||i.status==="buy") {
      if (!(i.sl<i.entryLow&&i.entryLow<=i.entryHigh&&i.tp1>i.entryHigh&&i.tp2>i.tp1)) return false;
    } else if (i.status==="short") {
      if (!(i.sl>i.entryHigh&&i.entryLow<=i.entryHigh&&i.tp1<i.entryLow&&i.tp2<i.tp1)) return false;
    }
    return (i.status==="long"&&i.dir===1&&scoreOk(i.score)&&i.score>0)
      ||(i.status==="short"&&i.dir===-1&&scoreOk(i.score)&&i.score<0)
      ||(i.status==="buy"&&scoreOk(i.score)&&i.score>0);
  }
  function vote(name, v, reason) {
    var label = v === 1 ? "偏多" : v === -1 ? "偏空" : v === 0 ? "中性" : "缺資料棄權";
    return { agent: name, vote: v, label: label, reason: reason };
  }
  function agentTechnical(i) {
    if (fin(i.score)==null||i.score<-100||i.score>100
        ||fin(i.adx)==null||i.adx<0||i.adx>100
        ||fin(i.rsi)==null||i.rsi<0||i.rsi>100)
      return vote("技術", null, "分數/ADX/RSI 缺資料或異常");
    if (Math.abs(i.score) < 20) return vote("技術", 0, "分數 " + i.score + " 證據弱，方向未形成");
    if (i.adx < 25) return vote("技術", 0, "分數 " + i.score + " 但 ADX " + i.adx.toFixed(0) + "<25 趨勢不夠強");
    return vote("技術", i.score > 0 ? 1 : -1,
      "分數 " + i.score + "、ADX " + i.adx.toFixed(0) + "、RSI " + i.rsi.toFixed(0) +
      (i.mtfLabel ? "、" + i.mtfLabel : ""));
  }
  function agentWhale(i) {
    var w = i.whale || {};
    var flow = (fin(w.takerRatio)!=null && w.takerRatio > 0) ? (w.takerRatio - 1) / (w.takerRatio + 1) : null;
    var book = fin(w.bookImbalance)!=null&&w.bookImbalance>=-1&&w.bookImbalance<=1 ? w.bookImbalance : null;
    var fr = fin(i.fundingRate)!=null&&Math.abs(i.fundingRate)<=0.02 ? i.fundingRate : null;
    if (fin(i.whaleScore)==null||i.whaleScore<-100||i.whaleScore>100) i = { ...i, whaleScore:null };
    if (i.whaleScore == null && flow == null && book == null && fr == null)
      return vote("莊家", null, "大戶/主動流/訂單簿/費率全缺");
    var s = 0, notes = [];
    if (i.whaleScore != null) { s += i.whaleScore / 50; notes.push("大戶指標 " + (i.whaleScore >= 0 ? "+" : "") + Math.round(i.whaleScore)); }
    if (flow != null) { s += flow; notes.push("主動流 " + (flow >= 0 ? "+" : "") + flow.toFixed(2)); }
    if (book != null) { s += book; notes.push("訂單簿 " + (book >= 0 ? "+" : "") + book.toFixed(2)); }
    if (fr != null) {
      notes.push("費率 " + (Number((fr * 100).toFixed(4)) === 0 ? "0.0000" : (fr * 100).toFixed(4)) + "%/8h");
      if (fr >= 0.0005) { s -= 0.3; notes.push("多頭擁擠，殺多風險"); }
      else if (fr <= -0.0005) { s += 0.3; notes.push("空頭擁擠，逼空燃料"); }
    }
    if (fin(i.oiChangePct)!=null&&Math.abs(i.oiChangePct)<=1000) notes.push("OI 6h " + (i.oiChangePct >= 0 ? "+" : "") + i.oiChangePct.toFixed(1) + "%");
    return vote("莊家", s >= 0.3 ? 1 : s <= -0.3 ? -1 : 0,
      notes.join("、") + "（公開資料推估，非真實倉位）");
  }
  function agentNews(i) {
    if (!window.DHNews || !DHNews.marketConclusion) return vote("新聞", null, "新聞模組未載入，不補假");
    var m = DHNews.marketConclusion("crypto");
    if (!m || fin(m.score)==null||m.score<-100||m.score>100) return vote("新聞", null, "新聞快照缺失/異常，不補假");
    return vote("新聞", m.score >= 20 ? 1 : m.score <= -20 ? -1 : 0,
      "大盤" + (m.basis || "新聞/論壇") + " " + (m.score >= 0 ? "+" : "") + m.score + "（" + m.label + "，情緒為關鍵字估計）" +
      (m.stale ? "，新聞快照逾 5 小時已排除計分、只剩論壇/背景" : ""));
  }
  function agentQuant(i) {
    if (fin(i.volRatio)==null||i.volRatio<0||i.volRatio>1000) return vote("量化", null, "量比缺資料/異常");
    var pos = fin(i.rangePos)!=null&&i.rangePos>=0&&i.rangePos<=1 ? i.rangePos : null;
    var notes = ["量比 " + i.volRatio.toFixed(2) + "x"];
    if (pos != null) notes.push("區間位置 " + Math.round(pos * 100) + "%");
    if (pos != null && pos >= 0.92 && i.volRatio < 1.5)
      return vote("量化", -1, notes.join("、") + "，貼區間高點且量不足，追高/均值回歸風險");
    if (pos != null && pos <= 0.08 && i.volRatio < 1.5)
      return vote("量化", 1, notes.join("、") + "，貼區間低點且量不足，追空/反彈風險");
    if (i.volRatio < 1.2) return vote("量化", 0, notes.join("、") + "，縮量無確認");
    return vote("量化", candOf(i),
      notes.join("、") + (candOf(i) ? "，放量同向確認" : "，放量但本幣無方向，不作同向確認"));
  }
  function agentRisk(i) {
    var cand = candOf(i);
    if (qualifiedOkOf(i))
      return vote("風險", cand, "已過全部硬門檻，單筆風險上限 1%" +
        (fin(i.costR)!=null ? "，costR " + (Math.ceil(i.costR*10000-1e-9)/10000).toFixed(4) : "") +
        (i.counterRegime ? "，逆勢單降倉" : ""));
    var blocks = blocksOf(i);
    if (blocks.length)
      return vote("風險", cand ? -cand : 0, "否決中：" + blocks.join("、") + "，風險 agent 反對進場");
    return vote("風險", 0, "未合格但無重大否決，等證據形成");
  }
  function agentMacro(i) {
    if (i.marketRegime !== "long" && i.marketRegime !== "short")
      return vote("宏觀", null, "BTC 4H regime 未知，fail-closed");
    var v = i.marketRegime === "long" ? 1 : -1;
    var cand = candOf(i);
    return vote("宏觀", v, "BTC 4H " + (v > 0 ? "偏多 risk-on" : "偏空 risk-off") +
      (cand === v ? "，本幣順勢" : cand ? "，本幣逆勢門檻 +15" : "，本幣無方向"));
  }
  function analyze(i) {
    if (!i||typeof i!=="object") i={};
    var votes = [agentTechnical(i), agentWhale(i), agentNews(i),
                 agentQuant(i), agentRisk(i), agentMacro(i)];
    var cand = candOf(i);
    var cast = votes.filter(function (v) { return v.vote === 1 || v.vote === -1; });
    var aligned = cast.filter(function (v) { return cand && v.vote === cand; });
    var opposed = cast.filter(function (v) { return cand && v.vote === -cand; });
    var verdict = qualifiedOkOf(i) ? "可做單機會（已合格）"
      : i.trendStart ? "等觸發現在不做" : "不做";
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
    var tail = a.verdict.indexOf("可做單") === 0 ? "失效：離開進場區不追、收盤穿越止損或評分反轉即作廢。"
      : a.verdict.indexOf("等觸發") === 0 ? "觸發：還缺證據全滿足且重掃合格才做；失效：分數反轉至反向、假突破/假跌破或 BTC 4H 翻向逆勢，等單取消。"
      : "等證據達門檻且重掃合格才重新評估，現在不做。";
    return "多 Agent 彙整：" + a.verdict + "（" + a.consensus + "）。" + tail +
      a.votes.map(function (v) { return v.agent + " " + v.label; }).join("、") +
      "。反對意見：" + a.dissent + "。規則型 agent 本地運算，不加分不放寬門檻、不宣稱勝率、不保證獲利、非投資建議。";
  }
  window.DHAgents = { analyze: analyze, summaryText: summaryText };
})();
