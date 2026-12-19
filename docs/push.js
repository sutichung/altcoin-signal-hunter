"use strict";
/* 合格訊號推播（PWA Web Push + 本機通知 fallback）
   - 真推播（App 關閉也收到）：PushManager 訂閱存 Supabase，後台掃描器用 VAPID 私鑰發送。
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
  function setStatus(text) { if (statusEl) statusEl.textContent = text; }


  /* ---- 關注幣推播偏好：存本機，並同步到 Supabase 訂閱列供後台發送端過濾 ---- */
  var PREF_KEY = "dh_watch_prefs";
  function loadPrefs() {
    var d = { coins: ["BTC"], btc: true, watchQualified: true, watchDir: true, allQualified: true, funding: true };
    try {
      var raw = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
      if (raw && Array.isArray(raw.coins)) {
        d.coins = raw.coins.map(normSym).filter(Boolean).slice(0, 30);
        ["btc","watchQualified","watchDir","allQualified","funding"].forEach(function (k) { if (typeof raw[k] === "boolean") d[k] = raw[k]; });
      }
    } catch (e) {}
    return d;
  }
  function normSym(v) {
    var sym = String(v || "").trim().toUpperCase().replace(/[-_/ ]?USDT$/, "").replace(/[^A-Z0-9]/g, "");
    return /^[A-Z0-9]{2,15}$/.test(sym) ? sym : null;
  }
  var prefs = loadPrefs();
  window.__dhWatchPrefs = function () { return JSON.parse(JSON.stringify(prefs)); };
  function savePrefs(sync) {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {}
    renderWatch();
    if (sync !== false) syncPrefs();
  }
  async function syncPrefs() {
    /* 已訂閱才同步；未訂閱時偏好先存本機，按開啟推播時一併寫入訂閱列 */
    try {
      if (!pushSupported() || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
      reg = reg || await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (!sub) return;
      await saveSubscription(sub);
      setWatchStatus("關注設定已同步：App 關閉時後台只推你選的幣與 BTC 方向變化。");
    } catch (e) {
      setWatchStatus("關注設定已存本機，後台同步待完成（" + (e && e.message ? e.message : e) + "）。頁面開著的通知不受影響。");
    }
  }
  function setWatchStatus(t) { var el = document.getElementById("watchStatus"); if (el) el.textContent = t; }
  function renderWatch() {
    var chips = document.getElementById("watchChips");
    if (chips) {
      chips.innerHTML = prefs.coins.length ? "" : '<span class="pool-info">尚未關注任何幣，在上方輸入幣種加入。</span>';
      prefs.coins.forEach(function (sym) {
        var chip = document.createElement("span"); chip.className = "watch-chip";
        chip.appendChild(document.createTextNode(sym));
        var x = document.createElement("button"); x.type = "button"; x.textContent = "×";
        x.setAttribute("aria-label", "移除關注 " + sym);
        x.addEventListener("click", function () {
          prefs.coins = prefs.coins.filter(function (c) { return c !== sym; });
          savePrefs(); setWatchStatus("已移除關注 " + sym + "。");
        });
        chip.appendChild(x); chips.appendChild(chip);
      });
    }
    var map = { watchBtcToggle: "btc", watchQualifiedToggle: "watchQualified", watchDirToggle: "watchDir", watchAllToggle: "allQualified", watchFundingToggle: "funding" };
    Object.keys(map).forEach(function (id) { var el = document.getElementById(id); if (el) el.checked = !!prefs[map[id]]; });
  }
  function bindWatch() {
    var input = document.getElementById("watchInput"), add = document.getElementById("watchAddBtn");
    function doAdd() {
      var sym = normSym(input && input.value);
      if (!sym) { setWatchStatus("幣種格式不對，輸入如 INIT、PEPE、SOL。"); return; }
      if (prefs.coins.indexOf(sym) >= 0) { setWatchStatus(sym + " 已在關注清單。"); if (input) input.value = ""; return; }
      if (prefs.coins.length >= 30) { setWatchStatus("關注上限 30 檔，先移除不看的幣。"); return; }
      prefs.coins.push(sym); if (input) input.value = "";
      savePrefs(); setWatchStatus("已關注 " + sym + "：合格訊號與方向變化會推播（依下方開關）。");
    }
    if (add) add.addEventListener("click", doAdd);
    if (input) input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doAdd(); } });
    var map = { watchBtcToggle: "btc", watchQualifiedToggle: "watchQualified", watchDirToggle: "watchDir", watchAllToggle: "allQualified", watchFundingToggle: "funding" };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener("change", function () { prefs[map[id]] = !!el.checked; savePrefs(); });
    });
    renderWatch();
  }

  function dndOn() { try { return localStorage.getItem("dh_dnd") === "1"; } catch (e) { return false; } }
  function localNotify(title, body, tag) {
    if (dndOn()) { try { localStorage.setItem("dh_last_signal", JSON.stringify({ msg: title + "：" + body, at: Date.now() })); } catch (e) {} return; } /* 勿擾：只記錄不彈窗 */
    try { if (window.toast) window.toast(body); } catch (e) {}
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    var payload = { title: title, body: body, tag: tag, url: "./" };
    var send = function (r) {
      if (r && r.active) r.active.postMessage({ type: "dh-local-notify", payload: payload });
      else if (r) r.showNotification(title, { body: body, tag: tag, icon: "icon.svg", data: { url: "./" } });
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
      if (prev === regime) return;
      try { localStorage.setItem("dh_btc_regime", regime); } catch (e) {}
      if (!prev || !prefs.btc) return;
      var word = regime === "long" ? "偏多（優先做多）" : "偏空（優先做空）";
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
      var changed = false;
      items.forEach(function (i) {
        if (prefs.coins.indexOf(i.sym) < 0) return;
        var dir = i.dir > 0 ? 1 : i.dir < 0 ? -1 : 0;
        if (!dir || Math.abs(i.score || 0) < 20) return; /* 弱分數不改基準，方向不飄 */
        var prev = dirs[i.sym] && dirs[i.sym].dir;
        if (prev === dir) return;
        dirs[i.sym] = { dir: dir, at: Date.now() }; changed = true;
        if (!prev) return; /* 第一次只建基準 */
        localNotify("關注幣方向變化｜" + i.sym,
          i.sym + " 方向由" + (prev > 0 ? "偏多" : "偏空") + "轉" + (dir > 0 ? "偏多" : "偏空") +
          "（分數 " + i.score + (i.status !== "watch" ? "，已合格" : "，未達合格門檻只觀察") + "）。進場前看即時價位，不保證獲利。",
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
  function bufToB64(buf) {
    var bytes = new Uint8Array(buf), s = "";
    bytes.forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  async function saveSubscription(sub) {
    var json = sub.toJSON();
    try { localStorage.setItem("dh_push_sub", JSON.stringify(json)); } catch (e) {}
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return "local";
    var res = await fetch(cfg.supabaseUrl + "/rest/v1/push_subscriptions?on_conflict=endpoint", {
      method: "POST",
      headers: {
        "apikey": cfg.supabaseAnonKey,
        "Authorization": "Bearer " + cfg.supabaseAnonKey,
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify({
        endpoint: json.endpoint,
        p256dh: json.keys && json.keys.p256dh,
        auth: json.keys && json.keys.auth,
        user_agent: navigator.userAgent.slice(0, 200),
        watch_coins: prefs.coins,
        notify_btc: prefs.btc,
        notify_watch_qualified: prefs.watchQualified,
        notify_watch_dir: prefs.watchDir,
        notify_all_qualified: prefs.allQualified,
        notify_funding: prefs.funding
      })
    });
    if (!res.ok) {
      /* 舊版訂閱表還沒有關注欄位時，退回只寫基本訂閱，不讓推播開不起來 */
      var retry = await fetch(cfg.supabaseUrl + "/rest/v1/push_subscriptions?on_conflict=endpoint", {
        method: "POST",
        headers: {
          "apikey": cfg.supabaseAnonKey,
          "Authorization": "Bearer " + cfg.supabaseAnonKey,
          "Content-Type": "application/json",
          "Prefer": "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify({
          endpoint: json.endpoint,
          p256dh: json.keys && json.keys.p256dh,
          auth: json.keys && json.keys.auth,
          user_agent: navigator.userAgent.slice(0, 200)
        })
      });
      if (!retry.ok) throw new Error("後台訂閱表未就緒（HTTP " + retry.status + "），需先跑 push-setup.sql");
      return "remote-basic";
    }
    return "remote";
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
    } catch (e) { setBtn("開啟推播（關注幣＋BTC 方向）", false); }
  }

  async function enablePush() {
    if (!pushSupported()) {
      setStatus(isIOS()
        ? "iPhone 推播步驟：Safari 分享 → 加入主畫面 → 從主畫面圖示開啟本站 → 再按「開啟推播」（需 iOS 16.4 以上）。"
        : "此瀏覽器不支援 Web Push，請用 Chrome / Safari 最新版。");
      return;
    }
    var perm = await Notification.requestPermission();
    if (perm !== "granted") { setStatus("通知權限未允許，推播無法開啟。可在系統設定 → 通知裡重新允許。"); refreshBtn(); return; }
    reg = reg || await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (sub) { // 已訂閱：送一則本機測試通知
      await reg.showNotification("cheng 數據獵手", { body: "推播測試：合格訊號會這樣通知你。", tag: "dh-test", icon: "icon.svg" });
      setStatus("推播已開啟，測試通知已送出。");
      return;
    }
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8(cfg.vapidPublicKey)
    });
    var where = await saveSubscription(sub);
    setStatus(where === "remote"
      ? "推播訂閱完成：App 關閉時，後台掃到新合格訊號也會推播到這支手機。"
      : "已訂閱（本機保存）；後台訂閱表就緒後重新按一次即可同步。");
    await reg.showNotification("cheng 數據獵手", { body: "推播已開啟：新合格訊號會通知你。", tag: "dh-test", icon: "icon.svg" });
    refreshBtn();
  }

  /* 本機合格通知：index.html checkNewQualified 呼叫。72 小時內同市場+幣+方向不重複吵。 */
  window.__dhNotifyQualified = function (fresh, market, msg) {
    try {
      if (dndOn()) return; /* 勿擾：只記錄不彈窗（index 已記錄） */
      /* 依關注偏好過濾：全推開=全部；關=只推關注幣（且關注合格開關開） */
      var watched = fresh.filter(function (i) { return prefs.coins.indexOf(i.sym) >= 0; });
      if (!prefs.allQualified) {
        if (!prefs.watchQualified || !watched.length) return;
        fresh = watched;
        msg = "關注幣新合格：" + fresh.map(function (i) { return i.sym + " " + (i.grade ? i.grade + " " : "") + (market === "spot" ? "買點" : i.status === "long" ? "做多" : "做空"); }).join("、");
      } else if (watched.length && prefs.watchQualified) {
        msg = "關注幣 " + watched.map(function (i) { return i.sym; }).join("、") + " 合格｜" + msg;
      }
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      var now = Date.now(), seen = {};
      try { seen = JSON.parse(localStorage.getItem("dh_notified") || "{}"); } catch (e) {}
      var isNew = fresh.some(function (i) {
        var k = market + ":" + i.sym + ":" + i.status;
        if (seen[k] && now - seen[k] < 72 * 3600 * 1000) return false;
        seen[k] = now; return true;
      });
      Object.keys(seen).forEach(function (k) { if (now - seen[k] > 72 * 3600 * 1000) delete seen[k]; });
      try { localStorage.setItem("dh_notified", JSON.stringify(seen)); } catch (e) {}
      if (!isNew || !reg) return;
      var payload = { title: "新合格訊號｜cheng 數據獵手", body: msg + "。進場前先看即時價位，不保證獲利。", tag: "dh-qualified", url: "./" };
      if (reg.active) reg.active.postMessage({ type: "dh-local-notify", payload: payload });
      else reg.showNotification(payload.title, { body: payload.body, tag: payload.tag, icon: "icon.svg", data: { url: "./" } });
    } catch (e) {}
  };

  document.addEventListener("DOMContentLoaded", function () {
    btn = document.getElementById("pushBtn");
    bindWatch();
    statusEl = document.getElementById("pushStatus");
    if (btn) btn.addEventListener("click", function () {
      enablePush().catch(function (e) { setStatus("推播開啟失敗：" + (e && e.message ? e.message : e)); refreshBtn(); });
    });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (r) { reg = r; refreshBtn();
        if (r.periodicSync) r.periodicSync.register("dh-snapshot", { minInterval: 15 * 60 * 1000 }).catch(function () {}); })
        .catch(function () { setBtn("推播：Service Worker 註冊失敗", false); });
    } else refreshBtn();
    if (isIOS() && !isStandalone()) setStatus("iPhone 要收到推播：先用 Safari「加入主畫面」，再從主畫面圖示開啟本站按開啟推播。");
  });
})();
