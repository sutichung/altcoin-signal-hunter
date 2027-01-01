"use strict";
/* 研究整合面板（量化專區）：把外部方法學做進系統，但守硬規則。
   - 盈虧比：分段 TP 已內建（TP1 2R / TP2 3.5R，權重 RR 2.75R），成本另計。
   - TradingAgents：專家分工+每數字附來源+先看計畫，後台研究用；不裝付費金鑰版。
   - Prism 六階段：程式/資料/回測/因子/即時/部署的誠實進度，不宣稱 edge。
   - Kronos K線模型：影子因子，未通過樣本外驗證前不進訊號、不覆蓋否決。
   - TradingView MCP Bridge：需電腦 TradingView Desktop+Claude Code，本機非官方；
     手機網站不能直接操作你的 TradingView，提供 Pine 複製與硬規則提示詞。 */
(function () {
  var PROMPTS = {
    scan: "用 TradingView MCP 掃描我的觀察清單：逐檔讀 K 線與指標，依硬規則判斷（合格分數門檻不放寬、假突破否決、量比/ADX/costR 閘門、資料缺失 fail-closed）。每檔只給三種結論之一：可做單機會（附進場區/止損/TP1/TP2/失效條件）、等觸發現在不做（寫明觸發價位或條件）、不做（寫明否決理由）。不要因為掃描速度快就降低門檻，不要宣稱勝率（樣本 n<30 不給百分比）。",
    draw: "在目前 TradingView 圖表上畫交易計畫：只有主訊號合格時才畫進場區、止損、TP1（2R）、TP2（3.5R）與失效線，並標明每條線的依據（結構/量能/波動）。不合格就只畫觀察觸發線並註明現在不做，不要畫出假裝可進場的價位。",
    backtest: "把目前策略轉成 Pine strategy() 回測：計入手續費與滑價、區分樣本內/樣本外、報告交易數 n、淨 R、最大回撤與逐筆清單。n<30 不宣稱勝率；樣本外淨 R 為負就明說無 edge，不得事後調參把結果修好看。回測不等於實盤，不下真單。"
  };
  function esc(s) { return (typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function copyText(text, btn) {
    function done() {
      if (btn) { var old = btn.textContent; btn.textContent = "已複製"; setTimeout(function () { btn.textContent = old; }, 1600); }
      /* 無障礙二審：成功也要經既有 role=status 告知（只改按鈕字不保證朗讀） */
      var s = document.getElementById("researchCopyStatus");
      if (s) s.textContent = "已複製到剪貼簿。";
      var box = document.getElementById("researchCopyFallback");
      if (box) box.hidden = true;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try {
        if (document.execCommand("copy")) done();
        else throw new Error("copy failed");
        document.body.removeChild(ta);
        return;
      } catch (e) { document.body.removeChild(ta); }
      /* 複製真的失敗：把原文放進可長按選取的文字框（提示詞/Pine 本來不在畫面上，
         只說「長按選取」使用者無字可抄、內容就遺失了） */
      var s = document.getElementById("researchCopyStatus");
      if (!s) return;
      s.textContent = "複製失敗，請長按下方文字框全選複製：";
      var box = document.getElementById("researchCopyFallback");
      if (!box) {
        box = document.createElement("textarea");
        box.id = "researchCopyFallback"; box.readOnly = true; box.rows = 6;
        box.setAttribute("aria-label", "手動複製文字");
        box.style.cssText = "width:100%;margin-top:6px";
        s.parentNode.insertBefore(box, s.nextSibling);
      }
      box.value = text; box.hidden = false;
      try { box.focus(); box.select(); } catch (e) {}
    }
  }
  function init() {
    var view = document.getElementById("quantView");
    if (!view || document.getElementById("researchPanel")) return;
    var panel = document.createElement("details");
    panel.className = "panel liq-panel count"; panel.id = "researchPanel";
    panel.innerHTML = "<summary>研究整合 · SMC/盈虧比/多代理/六階段/Kronos/TradingView 橋接 "
      + '<span class="liq-sum">影子驗證中 · 不放寬門檻</span></summary><div>'
      + '<p class="pool-info"><b>自動設定（後台控制）</b>：週期 4H 主掃描＋BTC 4H regime 定方向、單邊手續費 0.10%、'
      + "來回成本下限 0.3%、costR≤0.15、網站門檻趨勢55/盤整65/高波動70（後台封存分數±35/高波動±55，兩套定義不混）、方向翻轉需連續 2 次掃描；門檻寫死不可調鬆，"
      + "週期/手續費在右上角 ⚙ 設定調整，推播訂閱碼也在那裡複製。用語註解：regime＝市場狀態（偏多/偏空/盤整）、fail-closed＝資料不足或異常就保守停用只觀察不給假價位、edge＝扣成本後仍為正的優勢（未證實前不宣稱）。</p>"
      + '<p class="pool-info" id="autoPushSlot"></p>'
      + '<p class="pool-info"><b>盈虧比（已內建）</b>：合格訊號分段止盈 TP1=2R、TP2=3.5R，權重 RR=2.75R；'
      + "未計成本損益兩平勝率約 26.7%，成本以 costR≤0.15 另行把關。低勝率靠 RR 賺錢的前提是每筆先定 1R 風險、進場即設止損、"
      + "不共用保證金池放大；紙上帳本樣本以校準面板即時 n 為準（未滿 30不宣稱勝率或 edge）。</p>"
      + '<p class="pool-info"><b>五指標共振（RSI/EMA/MACD/VWAP/布林）</b>：五個都已在掃描因子內，'
      + "判讀規則：RSI&gt;70 不是賣訊（趨勢中可久待超買）、價格在 EMA200 上偏多/EMA20-50 回檔支撐、"
      + "MACD 穿越看動能、VWAP 上買方控制、布林變窄是壓縮待變盤。單看一個沒用，必須指標+支撐壓力+價格行為三者共振，"
      + "且仍過硬門檻（量比/ADX/costR/假突破否決）才合格；指標同向但門檻沒過一樣等觸發現在不做。</p>"
      + '<p class="pool-info"><b>交易時框框架（已內建）</b>：大時框定方向（BTC 4H regime 閘門，逆勢加嚴、未知 fail-closed）、'
      + "中時框找結構（1H 趨勢/BOS/Fib 回踩區/支撐壓力）、小時框等觸發（收盤確認防假突破，方向翻轉需連續 2 次掃描）。"
      + "三層同向才可能合格；大時框與小時框衝突一律等觸發現在不做，不用 5 分鐘情緒改 4H 方向、不因盯盤頻率提高就縮短持倉時框。"
      + "訊號有效期與掃描節奏對齊，過期不用舊價位。</p>"
      + '<p class="pool-info"><b>SMC 聰明錢判讀（已內建，僅供診斷）</b>：結構（HH/HL 與 BOS/CHoCH，收盤突破才算、影線穿過只是掃流動性）、'
      + "流動性（等高/等低與區間邊緣的止損池被掃後收回）、訂單塊 OB（結構突破前最後一根反向 K 的區間）、缺口 FVG（三根 K 未填補的失衡區）。"
      + "進場三步驟：①掃流動性收回 ②結構突破確認 ③回踩 OB/FVG 區——每幣卡片顯示三步驟具備幾步與 OB/FVG 區間。"
      + "硬規則：SMC 只作診斷證據，不加分、不放寬門檻，三步全齊仍要等主訊號合格（量比/ADX/costR/假突破否決全過）才做，不單靠 SMC 進場；"
      + "失效條件：收盤穿過 OB/FVG 區遠側，該區作廢不再等回踩。SMC 是公開教學概念、edge 未證實，不宣稱勝率。</p>"
      + '<p class="pool-info"><b>市場心理學防線（行為金融實證）</b>：結論先行——散戶虧損主因是行為不是資訊：'
      + "處置效應（贏太早賣、虧抱太久，Odean 1998 帳戶實證）、過度交易（Barber &amp; Odean 2000 最高換手組年報酬落後大盤 6.5 個百分點）、"
      + "損失厭惡驅動報復交易。系統對策已寫死：紙上連虧 ≥2 筆冷卻 24 小時不封新單、連勝 ≥3 筆單筆風險上限收緊0.5%永不加倉、"
      + "總風險 3%／單筆 ≤1%、止損止盈封存寫死、論壇極端一致看多=擁擠警告不追、新聞多方查證才通知。實務書（Douglas/Steenbarger/Elder）只取紀律框架，證據強度低於學術實證，不當訊號。</p>"
      + '<p class="pool-info"><b>全類別經典證據分級</b>：學術實證/統計驗證才進規則——量化（Chan 成本與容量、López de Prado 三重屏障標籤已對照紙上結算、meta-labeling 影子累積 n≥30 才談訓練、Aronson 資料探勘警告）、'
      + "風險（Kelly 只用分數 Kelly 且封頂 1%，全 Kelly 回撤不可承受）、選擇權（Natenberg/Hull：Max Pain 是履約價堆積不是拉價預測，IV 高時買方期望差）、"
      + "微結構（Harris：價差與深度是真成本，假牆/洗量使量能可造假，Cong 等 2023 估未監管交易所洗量逾七成——量比訊號必須配深度與跨所確認）。"
      + "實務經驗只作診斷（Murphy/Edwards&amp;Magee 型態、Nison 蠟燭、Wyckoff 吸籌出貨、Bulkowski 型態統計有存活者偏差需打折）；"
      + "Elliott 波浪與 Gann 證據弱、不可證偽，不進訊號。資金費率極端不單獨預測反轉（擁擠只降級不反手）。</p>"
      + '<p class="pool-info"><b>多代理研究（TradingAgents 概念）</b>：個股/宏觀/量化/風險四個專家分工、先看研究計畫、'
      + "每個數字附來源、最後只留一份報告。原專案需 Tauric 或其他模型 API 金鑰（付費），零預算不裝；"
      + "本系統在後台用同分工做研究，網站多 agent 投票是規則層、不是真 LLM，兩者不混稱。</p>"
      + '<p class="pool-info"><b>量化六階段進度</b>：程式 ✓ · 資料 ✓（公開免費來源，缺口誠實標示）· '
      + "回測 ✓（凍結回測 n=264 淨 -0.156R，edge 未證實；歷史回測不代表未來）· 因子研究 影子驗證中（證據衝突/莊家否決/Kronos）· "
      + "即時 紙上驗證（n 見校準面板）· 部署 GitHub Pages+後台排程（零預算不買 VPS、不自動下單）。"
      + "可重現研究、逐筆對帳、故障測試是升級檢查項，網站/後台不一致時以較嚴者為準。</p>"
      + '<p class="pool-info"><b>Kronos K線模型（影子因子）</b>：開源 K線基礎模型（mini/small/base），'
      + "只作未來 24h 方向的影子對照；獨立樣本外測試曾顯示方向訊號弱，未通過本系統 walk-forward+成本驗證前"
      + "不進合格判定、不覆蓋假突破/莊家否決，預測與主訊號衝突時降觀察。</p>"
      + '<p class="pool-info"><b>新影子模組（2026-12-25，全部僅供診斷）</b>：HAR-RV 波動預測（Corsi 2009，預測次日波動與 regime）、'
      + "IV 期限結構/DVOL（Deribit 免費，倒掛=事件風險定價）、25Δ skew（真 delta 內插，下行保護被買程度）、"
      + "HMM regime（偏空/盤整/偏多後驗機率）、OFI 訂單流失衡（Cont et al. 2014，假突破第二確認）、"
      + "ML 方向邏輯迴歸（walk-forward 扣 0.3% 成本淨 R 為負、輸動量基準，判定無 edge 不進 live）。"
      + "共同硬規則：不加分、不放寬門檻、不產生否決碼、衝突只降觀察；升級需前向 ≥90 天多 regime 扣成本穩定為正。"
      + "Agent 登錄表個數以模型面板登錄表即時計數為準（開源模型影子＋規則投票＋診斷模組），信心是證據強度不是勝率。</p>"
      + '<p class="pool-info"><b>缺口補源（免費公開源）</b>：代幣解鎖日曆（Token Command Center）、持幣集中度（Routescan 前 50 持有人）、'
      + "交易所淨流入代理（公開標籤錢包 RPC 自算，明標非全市場）、美股 IV（DoltHub EOD，無 OI 不算 Max Pain）、"
      + "論壇新增 Bluesky/Lemmy/Mastodon/4chan、新聞來源家數以新聞面板即時成功/失敗源數為準（含 Fed/ECB/SEC 官方陣營）、OKX 選擇權跨所對照、多所多空帳戶比。"
      + "仍無免費源的誠實標缺口不造假：全市場交易所淨流入、美股選擇權 OI/Max Pain、Reddit/Dcard/Binance Square 讀取、CoinGlass/CryptoQuant 付費資料（PTT Atom 已接線，後端 403 標缺口）。</p>"
      + '<p class="pool-info"><b>影子實驗結論（預註冊、跑前寫死判定）</b>：進場過濾四變體樣本外全變差不採用——'
      + "H（RS 相對強弱）-0.232R、I（布林壓縮）-0.528R、J（不追價，距 EMA26≤1ATR）-0.162R、K（RSI 非極端帶）-0.113R，"
      + "型態一致：盤整段少虧、趨勢段把贏家濾掉，不再加進場濾網、不調參重跑。"
      + "出場結構：L（TP1 後不移保本）樣本外 +0.052R 列前向影子候選不進 live（全體打平、regime 依賴）；"
      + "M（單一目標 2.75R 全出）-0.117R 不採用，分段保本保護價值大於拿滿。"
      + "成本結構：全體 gross -0.034R，來回成本降到零仍虧——成本不是主要問題、進場 edge 未證實才是；"
      + "收緊 costR 閘門是逆選擇（留下的極高波動交易更差），閘門維持 0.15 不收緊不放寬。"
      + "後續優先前向累積證明 edge，而非再調進場/出場/成本參數；影子升級需前向 ≥90 天多 regime 扣成本為正且贏基準。</p>"
      + '<p class="pool-info"><b>測試與驗證</b>：全系統測試以最近一次完整跑測結果為準（不在文案寫死項數，避免過期冒充現況；含網站一致性、推播可靠性、新聞論壇、風險、快照管線、各面板審計與安全審計），'
      + "門檻只收緊不放寬、fail-closed（缺資料/NaN/過期一律降觀察）、網站與後端不一致以較嚴者為準。"
      + "測試全過不等於有 edge：凍結回測淨 R 為負、紙上樣本未滿 30（n 見校準面板），證明仍靠前向累積，不宣稱勝率。</p>"
      + '<p class="pool-info"><b>TradingView MCP Bridge（本機）</b>：需電腦 TradingView Desktop + Claude Code + 本機 debug port，'
      + "是非官方橋接、更新可能失效；手機網站不能直接操作你的 TradingView，也不會叫你貼金鑰。"
      + "手機可用下面複製：Pine 輕量版貼到 TradingView，或把硬規則提示詞貼給電腦上的 Claude。</p>"
      + '<div class="filters">'
      + '<button type="button" id="copyPineBtn">複製 Pine 輕量版 v4</button>'
      + '<button type="button" data-prompt="scan">複製掃描提示詞</button>'
      + '<button type="button" data-prompt="draw">複製畫線提示詞</button>'
      + '<button type="button" data-prompt="backtest">複製回測提示詞</button></div>'
      + '<p class="pool-info" id="researchCopyStatus" role="status"></p>'
      + "</div>";
    view.insertBefore(panel, view.firstChild);
    panel.querySelectorAll("[data-prompt]").forEach(function (b) {
      b.addEventListener("click", function () { copyText(PROMPTS[b.getAttribute("data-prompt")], b); });
    });
    var pineBtn = document.getElementById("copyPineBtn");
    pineBtn.addEventListener("click", function () {
      fetch("tradingview-lite.txt?t=" + Date.now(), (function () {
        var o = { cache: "no-store" };
        try { o.signal = AbortSignal.timeout(8000); } catch (e) {}
        return o; })())
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
        .then(function (t) { if (!/^\/\/@version=\d/.test(t)) throw new Error("pine contract"); copyText(t, pineBtn); })
        .catch(function () {
          var s = document.getElementById("researchCopyStatus");
          if (s) s.textContent = "Pine 檔讀不到，複製失敗，不假裝成功；稍後重試。";
        });
    });
  }
  window.DHResearch = { _prompts: PROMPTS };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
