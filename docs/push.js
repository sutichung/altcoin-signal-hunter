"use strict";
/* 無障礙共用：面板整塊取代保留焦點序位與 details 開合，不丟回 body。
   push.js 以 defer 在面板模組前載入；模組單獨載入時各自 fallback
   只取代不還原焦點（正式頁面必有本 helper）。 */
window.__dhA11y=(function(){
  var SEL="a,button,summary,input,select,textarea";
  function cap(el){var ae=document.activeElement;
    if(!el||!ae||ae===document.body||!el.contains||!el.contains(ae)||!el.querySelectorAll)return -1;
    var f=el.querySelectorAll(SEL);
    for(var i=0;i<f.length;i++)if(f[i]===ae)return i;
    return -1;}
  function res(el,fi){if(fi<0||!el||!el.querySelectorAll)return;
    var nf=el.querySelectorAll(SEL),t=nf[Math.min(fi,nf.length-1)];
    if(t&&t.focus){try{t.focus({preventScroll:true});}catch(e){t.focus();}}}
  function swap(existing,html,insertFn){
    var fi=cap(existing),id=existing&&existing.id,node=null;
    if(existing&&typeof existing.replaceWith==="function"){
      var w=document.createElement("div");w.innerHTML=html;
      if(w.firstChild){node=w.firstChild;existing.replaceWith(node);}}
    if(!node){if(existing&&existing.remove)existing.remove();insertFn();
      node=id?document.getElementById(id):null;}
    if(node&&existing&&"open"in existing&&"open"in node)node.open=existing.open;
    res(node,fi);}
  return {cap:cap,res:res,swap:swap};
})();
/* 合格訊號推播（PWA Web Push + 本機通知 fallback）
   - 真推播（App 關閉也收到）：PushManager 訂閱產生訂閱碼，使用者貼給 Muse 一次，
     後台存本機訂閱檔並用 VAPID 私鑰發送（2026-12-22 使用者要求不用 Supabase）。
   - 本機通知：頁面開著掃到新合格訊號時，經 Service Worker 跳系統通知（去重 72 小時）。
   - iPhone：iOS 16.4+ 且必須「加入主畫面」後從圖示開啟，Safari 分頁內無法訂閱推播。 */
(function () {
  var cfg = window.DATA_HUNTER_PUSH_CONFIG || {};
  var btn = null, statusEl = null, reg = null;

  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  }
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent); }
  function pushSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }
  function setBtn(text, pressed) {
    if (!btn) return;
    btn.textContent = text;
    btn.setAttribute("aria-pressed", pressed ? "true" : "false");
  }
  /* 狀態播報：成功/一般訊息 role=status（polite）；失敗/需處理 role=alert，
     不只靠顏色或圖示。相同文字重複出現時先清空再寫入，否則讀屏不重唸，
     使用者會以為按了沒反應。 */
  function announce(el, text, isAlert) {
    if (!el) return;
    if (el.setAttribute) el.setAttribute("role", isAlert ? "alert" : "status");
    if (el.textContent === text) {
      el.textContent = "";
      setTimeout(function () { el.textContent = text; }, 30);
    } else el.textContent = text;
  }
  function setStatus(text, isAlert) { announce(statusEl, text, isAlert); }
  /* 複製失敗時訂閱碼放獨立唯讀文字框（可長按全選複製、焦點移過去），
     不塞進 live 區讓讀屏把整串碼唸完；複製成功即清空移除，不留敏感值在 DOM。 */
  var codeBox = null;
  function showCodeBox(code) {
    if (!statusEl || !statusEl.parentNode) return;
    if (!codeBox) {
      codeBox = document.createElement("textarea");
      codeBox.id = "pushCodeBox";
      codeBox.readOnly = true;
      codeBox.rows = 3;
      codeBox.setAttribute("aria-label", "訂閱碼，長按全選複製後貼到 Muse 聊天綁定");
      codeBox.style.width = "100%";
      codeBox.style.wordBreak = "break-all";
      statusEl.parentNode.insertBefore(codeBox, statusEl.nextSibling);
    }
    codeBox.value = code;
    codeBox.hidden = false;
    if (codeBox.focus) codeBox.focus();
  }
  function hideCodeBox() {
    if (codeBox) { codeBox.value = ""; codeBox.hidden = true; }
  }


  /* ---- 關注幣推播偏好：存本機，綁定時併入訂閱碼供後台發送端過濾（不用 Supabase） ---- */
  var PREF_KEY = "dh_watch_prefs";
  function loadPrefs() {
    var d = { coins: ["BTC"], btc: true, watchQualified: true, watchDir: true, allQualified: true, funding: true };
    try {
      var raw = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        if (Array.isArray(raw.coins))
          d.coins = raw.coins.map(normSym).filter(Boolean).filter(function (c, i, a) { return a.indexOf(c) === i; }).slice(0, 30);
        ["btc","watchQualified","watchDir","allQualified","funding"].forEach(function (k) { if (typeof raw[k] === "boolean") d[k] = raw[k]; });
      }
    } catch (e) {}
    return d;
  }
  function normSym(v) {
    if (typeof v !== "string") return null;
    var sym = v.trim().toUpperCase().replace(/[-_/ ]?USDT$/, "").replace(/[^A-Z0-9]/g, "");
    return /^[A-Z0-9]{2,15}$/.test(sym) ? sym : null;
  }
  var prefs = loadPrefs();
  window.__dhWatchPrefs = function () { return JSON.parse(JSON.stringify(prefs)); };
  function savePrefs(sync) {
    var saved = true;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { saved = false; }
    renderWatch();
    if (sync !== false) syncPrefs(saved);
    return saved;
  }
  async function syncPrefs(saved) {
    /* 不用 Supabase：偏好存本機，綁定時併入訂閱碼；改偏好後再按推播按鈕複製新碼貼給 Muse。
       儲存失敗（空間滿/隱私模式）不假稱已存：本次開啟仍有效、訂閱碼含新偏好，關掉會遺失。 */
    setWatchStatus(saved === false
      ? "⚠ 本機儲存失敗（空間滿或隱私模式）：關注設定只在本次開啟有效，關掉會遺失。請現在按上方推播按鈕複製新訂閱碼貼到 Muse 聊天綁定，後台才會記住。"
      : "關注設定已存本機。改完關注後，按上方推播按鈕複製新訂閱碼貼到 Muse 聊天，後台才會同步。",
      saved === false);
  }
  function setWatchStatus(t, isAlert) { announce(document.getElementById("watchStatus"), t, isAlert); }
  function renderWatch() {
    var chips = document.getElementById("watchChips");
    if (chips) {
      chips.innerHTML = prefs.coins.length ? "" : '<span class="pool-info">尚未關注任何幣，在上方輸入幣種加入。</span>';
      prefs.coins.forEach(function (sym, idx) {
        var chip = document.createElement("span"); chip.className = "watch-chip";
        chip.appendChild(document.createTextNode(sym));
        var x = document.createElement("button"); x.type = "button"; x.textContent = "×";
        x.setAttribute("aria-label", "移除關注 " + sym);
        x.addEventListener("click", function () {
          prefs.coins = prefs.coins.filter(function (c) { return c !== sym; });
          var saved = savePrefs();
          if (saved) setWatchStatus("已移除關注 " + sym + "。");
          /* 被按的按鈕已被重繪移除：焦點移到同位置的下一個移除鈕
             （或前一個、或輸入框），不讓鍵盤/讀屏焦點掉回頁首。 */
          var btns = chips.querySelectorAll ? chips.querySelectorAll("button") : [];
          var next = btns[Math.min(idx, btns.length - 1)] || document.getElementById("watchInput");
          if (next && next.focus) next.focus();
        });
        chip.appendChild(x); chips.appendChild(chip);
      });
    }
    var map = { watchBtcToggle: "btc", watchQualifiedToggle: "watchQualified", watchDirToggle: "watchDir", watchAllToggle: "allQualified", watchFundingToggle: "funding" };
    Object.keys(map).forEach(function (id) { var el = document.getElementById(id); if (el) el.checked = !!prefs[map[id]]; });
  }
  function bindWatch() {
    var input = document.getElementById("watchInput"), add = document.getElementById("watchAddBtn");
    /* 輸入框與狀態訊息綁定：讀屏聚焦輸入框時唸得到結果/錯誤說明 */
    if (input && input.setAttribute) input.setAttribute("aria-describedby", "watchStatus");
    function doAdd() {
      var sym = normSym(input && input.value);
      if (!sym) {
        if (input && input.setAttribute) input.setAttribute("aria-invalid", "true");
        setWatchStatus("幣種格式不對，輸入如 INIT、PEPE、SOL。", true); return;
      }
      if (input && input.setAttribute) input.setAttribute("aria-invalid", "false");
      if (prefs.coins.indexOf(sym) >= 0) { setWatchStatus(sym + " 已在關注清單。"); if (input) input.value = ""; return; }
      if (prefs.coins.length >= 30) { setWatchStatus("關注上限 30 檔，先移除不看的幣。", true); return; }
      prefs.coins.push(sym); if (input) input.value = "";
      if (savePrefs()) setWatchStatus("已關注 " + sym + "：合格訊號與方向變化會推播（依下方開關）。");
    }
    if (add) add.addEventListener("click", doAdd);
    if (input) {
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doAdd(); } });
      input.addEventListener("input", function () { if (input.setAttribute) input.setAttribute("aria-invalid", "false"); });
    }
    /* 原生 checkbox + 可見 label 包裹即有名稱與勾選狀態，不另加 role=switch
       （switch 需自管 aria-checked，反而容易與實際狀態不一致）。 */
    var map = { watchBtcToggle: "btc", watchQualifiedToggle: "watchQualified", watchDirToggle: "watchDir", watchAllToggle: "allQualified", watchFundingToggle: "funding" };
    var names = { btc: "BTC 多空方向變化推播", watchQualified: "關注幣合格訊號推播",
      watchDir: "關注幣方向變化推播", allQualified: "全部幣合格訊號推播", funding: "資金費率異常推播" };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener("change", function () {
        prefs[map[id]] = !!el.checked;
        if (savePrefs()) setWatchStatus(names[map[id]] + (el.checked ? "已開啟。" : "已關閉。")
          + "改完關注後，按上方推播按鈕複製新訂閱碼貼到 Muse 聊天，後台才會同步。");
      });
    });
    renderWatch();
  }

  function fin(v){return typeof v==="number"&&Number.isFinite(v)?v:null;}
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
  function qualifiedOk(i){
    var vq=verdictQualifiedOk(i);if(vq===false)return false;
    /* 與 index isCryptoQualified 同判準：缺門檻/costR、價位已衝出進場區
       都不推「合格」，不拿主畫面已降觀察的單吵使用者。 */
    if(!i||typeof i!=="object"||(i.status!=="long"&&i.status!=="short"))return false;
    if(typeof i.sym!=="string"||!/^[A-Z0-9]{2,15}$/.test(i.sym))return false;
    /* 否決標記與合格並存不推（與 isCryptoQualified 同口徑，嚴者勝） */
    if((i.conflicts&&i.conflicts.length)||i.watchReason||i.altcoinGuard
        ||i.backendGuard||i.tradeGate)return false;
    if(i.market==="spot"&&i.status==="short")return false;
    if(Array.isArray(i.tradeExchanges)&&!i.tradeExchanges.length)return false;
    if((i.status==="long"&&(i.mmPhaseCode==="suspected_distribution"||i.mmPhaseCode==="suspected_long_squeeze_distribution"))
        ||(i.status==="short"&&(i.mmPhaseCode==="suspected_accumulation"||i.mmPhaseCode==="suspected_short_squeeze")))return false;
    if(i.volatile===true&&(fin(i.costR)==null||i.costR>0.10
        ||(fin(i.baseThreshold)!=null?i.baseThreshold:i.threshold)<55))return false;
    if(i.maxCostR!=null&&(fin(i.maxCostR)==null||i.maxCostR<=0
        ||fin(i.costR)==null||i.costR>i.maxCostR))return false;
    var threshold=fin(i.threshold);
    var levels=[i.price,i.entryLow,i.entryHigh,i.sl,i.tp1,i.tp2];
    if(threshold==null||!levels.every(function(v){return fin(v)!=null&&v>0;}))return false;
    var risk=Math.abs((i.entryLow+i.entryHigh)/2-i.sl);
    return fin(i.score)!=null&&threshold>=35&&threshold<=100
      &&((i.status==="long"&&i.dir===1&&i.score>=threshold)
        ||(i.status==="short"&&i.dir===-1&&i.score<=-threshold))
      &&i.entryLow<=i.entryHigh
      &&(i.status==="long"?(i.sl<i.entryLow&&i.tp1>i.entryHigh&&i.tp2>i.tp1)
                          :(i.sl>i.entryHigh&&i.tp1<i.entryLow&&i.tp2<i.tp1))
      &&fin(i.costR)!=null&&i.costR>0&&i.costR<=0.15
      &&risk>0&&i.price>=i.entryLow-0.5*risk&&i.price<=i.entryHigh+0.5*risk
      &&(vq===true||(fin(i.analyzedAt)!=null&&i.analyzedAt>0
        &&i.analyzedAt<=Date.now()+60000&&Date.now()-i.analyzedAt<=600000));
  }
  function dndOn() { if (window.__dhDnd === true) return true; try { return localStorage.getItem("dh_dnd") === "1"; } catch (e) { return false; } }
  function localNotify(title, body, tag) {
    if (dndOn()) { try { localStorage.setItem("dh_last_signal", JSON.stringify({ msg: title + "：" + body, at: Date.now() })); } catch (e) {} return; } /* 勿擾：只記錄不彈窗 */
    try { if (window.toast) window.toast(body); } catch (e) {}
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    var payload = { title: title, body: body, tag: tag, url: "./" };
    var send = function (r) {
      try {
        if (r && r.active) r.active.postMessage({ type: "dh-local-notify", payload: payload });
        else if (r) { var pr = r.showNotification(title, { body: body, tag: tag, icon: "icon.svg", data: { url: "./" } }); if (pr && pr.catch) pr.catch(function () {}); }
      } catch (e) {}
    };
    if (reg) send(reg);
    else if ("serviceWorker" in navigator) navigator.serviceWorker.ready.then(function (r) { reg = r; send(r); }).catch(function () {});
  }

  window.__dhLocalNotify = localNotify;

  /* BTC 多空方向變化：BTC 4H regime（EMA12/50 已收盤）翻向才推，第一次只建基準不吵 */
  window.__dhOnBtcRegime = function (regime) {
    try {
      if (regime !== "long" && regime !== "short") return;
      var prev = null;
      try { prev = localStorage.getItem("dh_btc_regime"); } catch (e) {}
      if (prev !== "long" && prev !== "short") prev = null;
      if (prev === regime) return;
      try { localStorage.setItem("dh_btc_regime", regime); } catch (e) {}
      if (!prev || !prefs.btc) return;
      var word = regime === "long" ? "偏多" : "偏空";
      var prevWord = prev === "long" ? "偏多" : "偏空";
      localNotify("BTC 方向變化｜cheng 數據獵手",
        "BTC 4H 由" + prevWord + "轉" + word + "。市場調整方向已翻轉，逆勢單門檻 +15 分；進場前看即時價位，不保證獲利。",
        "dh-btc-regime");
    } catch (e) {}
  };

  /* 關注幣方向變化：合約掃描評分方向翻轉且分數夠強（|score|>=20 遲滯防飄）才推 */
  window.__dhOnWatchScan = function (market, items) {
    try {
      if (market !== "perp" || !prefs.watchDir || !prefs.coins.length || !Array.isArray(items)) return;
      var dirs = {};
      try { dirs = JSON.parse(localStorage.getItem("dh_watch_dirs") || "{}"); } catch (e) {}
      if (!dirs || typeof dirs !== "object" || Array.isArray(dirs)) dirs = {};
      var changed = false;
      items.forEach(function (i) {
        if (!i || typeof i !== "object" || typeof i.sym !== "string") return;
        if (prefs.coins.indexOf(i.sym) < 0) return;
        var dir = i.dir === 1 ? 1 : i.dir === -1 ? -1 : 0;
        if (!dir || fin(i.score)==null || Math.abs(i.score) < 20
            || (dir>0&&i.score<20)||(dir<0&&i.score>-20)
            || fin(i.analyzedAt)==null||i.analyzedAt>Date.now()+60000
            || Date.now()-i.analyzedAt>600000) return;
        var prevEntry = dirs[i.sym];
        var prevAt = prevEntry && fin(prevEntry.at);
        var prev = prevEntry && (prevEntry.dir === 1 || prevEntry.dir === -1)
          && prevAt != null && prevAt <= Date.now() && Date.now() - prevAt <= 7 * 24 * 3600 * 1000
          ? prevEntry.dir : null; /* 壞值/過舊基準不拿來判翻轉，只重建 */
        if (prev === dir) return;
        dirs[i.sym] = { dir: dir, at: Date.now() }; changed = true;
        if (!prev) return; /* 第一次只建基準 */
        localNotify("關注幣方向變化｜" + i.sym,
          i.sym + " 方向由" + (prev > 0 ? "偏多" : "偏空") + "轉" + (dir > 0 ? "偏多" : "偏空") +
          "（分數 " + i.score + (qualifiedOk(i) ? "，已合格" : "，未達合格門檻只觀察") + "）。進場前看即時價位，不保證獲利。",
          "dh-watch-dir-" + i.sym);
      });
      if (changed) { try { localStorage.setItem("dh_watch_dirs", JSON.stringify(dirs)); } catch (e) {} }
    } catch (e) {}
  };

  function urlB64ToUint8(b64) {
    var pad = "=".repeat((4 - b64.length % 4) % 4);
    var raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  /* bufToB64 死碼移除（訂閱碼走 toJSON keys，2026-12-25 靜態分析） */
  function endpointHash(ep) {
    var h = 2166136261;
    for (var i = 0; i < ep.length; i++) { h ^= ep.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ":" + ep.length;
  }
  function subscriptionCode(json) {
    var epOk = false;
    try { var u = new URL(json && json.endpoint); epOk = u.protocol === "https:" && !!u.hostname && !u.username && !u.password; } catch (e) {}
    if (!json || !epOk || !json.keys
        || typeof json.keys.p256dh !== "string" || !/^[A-Za-z0-9_-]{20,}$/.test(json.keys.p256dh)
        || typeof json.keys.auth !== "string" || !/^[A-Za-z0-9_-]{20,}$/.test(json.keys.auth))
      throw new Error("訂閱資料不完整，請關閉推播後重新開啟再試。");
    var payload = { endpoint: json.endpoint, p256dh: json.keys && json.keys.p256dh,
      auth: json.keys && json.keys.auth, watch_coins: prefs.coins,
      notify_btc: prefs.btc, notify_watch_qualified: prefs.watchQualified,
      notify_watch_dir: prefs.watchDir, notify_all_qualified: prefs.allQualified,
      notify_funding: prefs.funding, notify_distribution: true };
    var raw = unescape(encodeURIComponent(JSON.stringify(payload)));
    return "DHPS1." + btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  async function copySubscriptionCode(sub) {
    var json = sub.toJSON();
    var code = subscriptionCode(json);
    /* 只存 endpoint 雜湊（非 endpoint 本身）：日後訂閱被瀏覽器輪替時
       能發現與已綁定碼不同，提醒複製新碼，不存敏感值。 */
    try { localStorage.setItem("dh_push_ep_hash", endpointHash(json.endpoint)); } catch (e) {}
    try { await navigator.clipboard.writeText(code); return { code: code, copied: true }; }
    catch (e) { return { code: code, copied: false }; }
  }
  async function saveSubscription(sub) {
    /* 訂閱 endpoint/keys 是敏感值：不存 localStorage（SW pushManager 本身保存訂閱），並清掉舊版殘留 */
    try { localStorage.removeItem("dh_push_sub"); } catch (e) {}
    return "local-code";
  }

  async function refreshBtn() {
    if (!pushSupported()) {
      setBtn(isIOS() && !isStandalone() ? "推播：先加入主畫面" : "推播：此瀏覽器不支援", false);
      return;
    }
    if (Notification.permission === "denied") { setBtn("推播：已被封鎖（去設定開）", false); return; }
    try {
      var sub = reg && await reg.pushManager.getSubscription();
      setBtn(sub ? "推播：開（點我測試）" : "開啟推播（關注幣＋BTC 方向）", !!sub);
      if (sub) {
        try {
          var bound = localStorage.getItem("dh_push_ep_hash");
          var cur = sub.toJSON && sub.toJSON().endpoint;
          if (bound && typeof cur === "string" && endpointHash(cur) !== bound)
            setStatus("推播訂閱已變更：點上方推播按鈕複製新訂閱碼，貼到 Muse 聊天重新綁定，否則後台推不到。", true);
        } catch (e) {}
      }
    } catch (e) { setBtn("開啟推播（關注幣＋BTC 方向）", false); }
  }

  function vapidKeyBytes() {
    if (typeof cfg.vapidPublicKey !== "string" || !cfg.vapidPublicKey)
      throw new Error("推播設定缺失（VAPID 公鑰），請稍後再試。");
    var bytes = urlB64ToUint8(cfg.vapidPublicKey);
    if (bytes.length !== 65 || bytes[0] !== 4) throw new Error("推播設定異常（VAPID 公鑰格式），請稍後再試。");
    return bytes;
  }
  function subKeyMatches(sub) {
    try {
      var cur = sub && sub.options && sub.options.applicationServerKey;
      if (!cur) return true; /* 舊瀏覽器拿不到就沿用，不誤殺既有訂閱 */
      var a = new Uint8Array(cur), b = vapidKeyBytes();
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    } catch (e) { return true; }
  }

  async function enablePush() {
    if (!pushSupported()) {
      setStatus(isIOS()
        ? "iPhone 推播步驟：Safari 分享 → 加入主畫面 → 從主畫面圖示開啟本站 → 再按「開啟推播」（需 iOS 16.4 以上）。"
        : "此瀏覽器不支援 Web Push，請用 Chrome / Safari 最新版。", true);
      return;
    }
    var perm = await Notification.requestPermission();
    if (perm !== "granted") { setStatus("通知權限未允許，推播無法開啟。可在系統設定 → 通知裡重新允許。", true); refreshBtn(); return; }
    if (!reg) {
      reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(function (_, rej) { setTimeout(function () { rej(new Error("Service Worker 未就緒，請重新整理頁面再試。")); }, 8000); })
      ]);
    }
    var sub = await reg.pushManager.getSubscription();
    if (sub && !subKeyMatches(sub)) { /* 後台 VAPID 金鑰已輪替：舊訂閱收不到，退訂重訂 */
      try { await sub.unsubscribe(); } catch (e) {}
      sub = null;
    }
    if (sub) { // 已訂閱：複製訂閱碼供綁定/同步偏好，並送本機測試通知
      var c0 = await copySubscriptionCode(sub);
      try { await reg.showNotification("cheng 數據獵手", { body: "推播測試：合格訊號會這樣通知你。", tag: "dh-test", icon: "icon.svg" }); } catch (e) {}
      if (c0.copied) { hideCodeBox(); setStatus("訂閱碼已複製：貼到 Muse 聊天一次完成綁定，之後 App 關閉也會收到系統通知。"); }
      else { setStatus("自動複製失敗：訂閱碼已放在下方文字框，請長按全選複製，貼到 Muse 聊天綁定。", true); showCodeBox(c0.code); }
      return;
    }
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidKeyBytes()
    });
    await saveSubscription(sub);
    var c1 = await copySubscriptionCode(sub);
    if (c1.copied) { hideCodeBox(); setStatus("訂閱碼已複製：貼到 Muse 聊天一次完成綁定，之後 App 關閉也會收到系統通知。"); }
    else { setStatus("自動複製失敗：訂閱碼已放在下方文字框，請長按全選複製，貼到 Muse 聊天綁定。", true); showCodeBox(c1.code); }
    try { await reg.showNotification("cheng 數據獵手", { body: "推播已開啟：新合格訊號會通知你。", tag: "dh-test", icon: "icon.svg" }); } catch (e) {}
    refreshBtn();
  }

  /* 本機合格通知：index.html checkNewQualified 呼叫。72 小時內同市場+幣+方向不重複吵。 */
  window.__dhNotifyQualified = function (fresh, market, msg) {
    try {
      if (!Array.isArray(fresh)) return;
      fresh = fresh.filter(qualifiedOk);
      if (!fresh.length) return;
      if (dndOn()) return; /* 勿擾：只記錄不彈窗（index 已記錄） */
      /* 依關注偏好過濾：全推開=全部；關=只推關注幣（且關注合格開關開） */
      var watched = fresh.filter(function (i) { return prefs.coins.indexOf(i.sym) >= 0; });
      if (!prefs.allQualified) {
        if (!prefs.watchQualified || !watched.length) return;
        fresh = watched;
        msg = "關注幣新合格：" + fresh.map(function (i) { return i.sym + " " + (typeof i.grade === "string" && /^[A-Z+]{1,3}$/.test(i.grade) ? i.grade + " " : "") + (market === "spot" ? "買點" : i.status === "long" ? "做多" : "做空"); }).join("、");
      } else if (watched.length && prefs.watchQualified) {
        msg = "關注幣 " + watched.map(function (i) { return i.sym; }).join("、") + " 合格｜" + msg;
      }
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      var now = Date.now(), seen = {};
      try { seen = JSON.parse(localStorage.getItem("dh_notified") || "{}"); } catch (e) {}
      if (!seen||typeof seen!=="object"||Array.isArray(seen)) seen={};
      var isNew = fresh.some(function (i) {
        var k = market + ":" + i.sym + ":" + i.status;
        var prev = fin(seen[k]);
        if (prev!=null && prev<=now && now - prev < 72 * 3600 * 1000) return false;
        seen[k] = now; return true;
      });
      Object.keys(seen).forEach(function (k) {
        var v=fin(seen[k]);
        if (v==null||v>now||now-v > 72 * 3600 * 1000) delete seen[k];
      });
      try { localStorage.setItem("dh_notified", JSON.stringify(seen)); } catch (e) {}
      if (!isNew) return;
      var payload = { title: "新合格訊號｜cheng 數據獵手", body: msg + "。紙上驗證非下單建議，進場前先看即時價位與止損，不保證獲利。", tag: "dh-qualified", url: "./" };
      var deliver = function (r) {
        if (!r) return false;
        try {
          if (r.active) r.active.postMessage({ type: "dh-local-notify", payload: payload });
          else { var pr = r.showNotification(payload.title, { body: payload.body, tag: payload.tag, icon: "icon.svg", data: { url: "./" } }); if (pr && pr.catch) pr.catch(function () {}); }
          return true;
        } catch (e) { return false; }
      };
      if (deliver(reg)) return;
      /* SW 還沒就緒：等 ready 再送，送出前不寫去重紀錄，避免通知遺失又被 72h 去重擋掉 */
      Object.keys(seen).forEach(function (k) { if (seen[k] === now) delete seen[k]; });
      try { localStorage.setItem("dh_notified", JSON.stringify(seen)); } catch (e) {}
      if ("serviceWorker" in navigator) navigator.serviceWorker.ready.then(function (r) {
        reg = r;
        if (!deliver(r)) return;
        fresh.forEach(function (i) { seen[market + ":" + i.sym + ":" + i.status] = Date.now(); });
        try { localStorage.setItem("dh_notified", JSON.stringify(seen)); } catch (e) {}
      }).catch(function () {});
    } catch (e) {}
  };

  document.addEventListener("DOMContentLoaded", function () {
    try { localStorage.removeItem("dh_push_sub"); } catch (e) {} /* 清舊版敏感殘留 */
    btn = document.getElementById("pushBtn");
    bindWatch();
    statusEl = document.getElementById("pushStatus");
    var pushBusy = false;
    if (btn) btn.addEventListener("click", function () {
      if (pushBusy) return;
      pushBusy = true;
      btn.setAttribute("aria-disabled", "true");
      btn.setAttribute("aria-busy", "true");
      enablePush().catch(function (e) { setStatus("推播開啟失敗：" + (e && e.message ? e.message : e), true); refreshBtn(); })
        .finally(function () {
          pushBusy = false;
          btn.setAttribute("aria-disabled", "false");
          btn.setAttribute("aria-busy", "false");
        });
    });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (r) { reg = r; refreshBtn();
        if (r.periodicSync) r.periodicSync.register("dh-snapshot", { minInterval: 15 * 60 * 1000 }).catch(function () {}); })
        .catch(function () { setBtn("推播：Service Worker 註冊失敗", false); setStatus("推播元件註冊失敗，請重新整理頁面再試。", true); });
    } else refreshBtn();
    if (isIOS() && !isStandalone()) setStatus("iPhone 要收到推播：先用 Safari「加入主畫面」，再從主畫面圖示開啟本站按開啟推播。");
  });
})();
