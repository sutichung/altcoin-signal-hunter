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
        user_agent: navigator.userAgent.slice(0, 200)
      })
    });
    if (!res.ok) throw new Error("後台訂閱表未就緒（HTTP " + res.status + "），需先跑 push-setup.sql");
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
      setBtn(sub ? "推播：開（點我測試）" : "開啟合格訊號推播", !!sub);
    } catch (e) { setBtn("開啟合格訊號推播", false); }
  }

  async function enablePush() {
    if (!pushSupported()) {
      setStatus(isIOS()
        ? "iPhone 推播步驟：Safari 分享 → 加入主畫面 → 從主畫面圖示開啟本站 → 再按「開啟合格訊號推播」（需 iOS 16.4 以上）。"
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
    statusEl = document.getElementById("pushStatus");
    if (btn) btn.addEventListener("click", function () {
      enablePush().catch(function (e) { setStatus("推播開啟失敗：" + (e && e.message ? e.message : e)); refreshBtn(); });
    });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").then(function (r) { reg = r; refreshBtn(); })
        .catch(function () { setBtn("推播：Service Worker 註冊失敗", false); });
    } else refreshBtn();
    if (isIOS() && !isStandalone()) setStatus("iPhone 要收到推播：先用 Safari「加入主畫面」，再從主畫面圖示開啟本站按開啟推播。");
  });
})();
