"use strict";
/* cheng 數據獵手 Service Worker：Web Push + 本機通知 + 殼層秒開。
   只快取同站靜態殼層（html/js/svg/manifest）stale-while-revalidate：
   進站先開舊殼、背景抓新版；行情 API 與 scan-snapshot.json 永不快取，
   訊號價位只來自即時掃描或標時間的快照，不拿舊頁面價位開單。 */
var SHELL_CACHE = "dh-shell-v1225-2900";
var SHELL = ["./", "index.html", "push.js", "push-config.js", "liq.js", "us-cfd.js", "news.js", "altcoin.js", "quant.js", "traders.js", "calibration.js", "knowledge.js", "agents.js", "congress.js", "context.js", "research.js", "forums.js", "models.js", "risk.js", "selfheal.js", "insights.js", "futures.js", "gaps.js", "tw-layer.js", "pump.js", "alert-history.js", "refresh10s.js", "app.css", "terminal.css", "icon.svg", "logo.svg", "manifest.webmanifest"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL_CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return fetch(u, { cache: "no-cache" }).then(function (r) { if (r && r.ok && !(/\.(js|css|svg|webmanifest)$/.test(u) && /text\/html/i.test(r.headers.get("content-type") || ""))) return c.put(u, r).then(function () { return true; }); return false; }).catch(function () { return false; }); }))
      .then(function (oks) {
        /* 核心殼（首頁）抓不到就不啟用新版：舊 SW 與舊殼繼續服務，
           不讓一次部署/網路失敗把離線殼換成半套。非核心檔仍逐檔容錯。 */
        if (!oks[0] && !oks[1]) throw new Error("shell core fetch failed");
      });
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  /* cache API 拋錯（quota/損壞）不得擋啟用：清不掉舊殼也要 claim，
     否則新 SW 永遠不接管、舊殼+新快照混搭無限期。 */
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("dh-shell-") === 0 && k !== SHELL_CACHE; }).map(function (k) { return caches.delete(k).catch(function () {}); })); /* 只清自己的殼，不刪同源其他 App 快取 */
  }).catch(function () {}).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("scan-snapshot.json") || url.pathname.endsWith("news-snapshot.json") || url.pathname.endsWith("altcoin-context.json") || url.pathname.endsWith("calibration-snapshot.json") || url.pathname.endsWith("knowledge-snapshot.json") || url.pathname.endsWith("traders-snapshot.json") || url.pathname.endsWith("version.json") || url.pathname.endsWith("universe-snapshot.json") || url.pathname.endsWith("congress-snapshot.json") || url.pathname.endsWith("options-snapshot.json") || url.pathname.endsWith("flow-snapshot.json") || url.pathname.endsWith("forums-snapshot.json") || url.pathname.endsWith("ensemble-snapshot.json") || url.pathname.endsWith("agents-snapshot.json") || url.pathname.endsWith("risk-snapshot.json") || url.pathname.endsWith("pump-snapshot.json") || url.pathname.endsWith("futures-snapshot.json") || url.pathname.endsWith("gaps-snapshot.json") || url.pathname.endsWith("tw3-snapshot.json") || url.pathname.endsWith("alert-history-snapshot.json") || url.pathname.endsWith("tradingview-lite.txt")) return; /* 永遠抓最新 */
  /* 只快取殼層白名單：所有 snapshot/json/txt 永不進快取（防舊價位與敏感資料殘留） */
  if (!/\.(html|js|css|svg|webmanifest)$/.test(url.pathname) && !url.pathname.endsWith("/")) return;
  var isNav = e.request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("index.html");
  e.respondWith(caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).catch(function () { return undefined; }).then(function (hit) {
      /* HTML 網路優先（no-store 繞過 Pages 10 分鐘快取）：書籤開到的一定是新版，離線才用殼 */
      var fresh = fetch(e.request.url, { cache: isNav ? "no-store" : "no-cache" }).then(function (res) {
        if (res && res.ok) { if (!(/\.(js|css|svg|webmanifest)$/.test(url.pathname) && /text\/html/i.test(res.headers.get("content-type") || ""))) cache.put(url.origin + url.pathname, res.clone()).catch(function () {}); return res; }
        return hit || res; /* 部署中/伺服器 5xx：有殼先用殼，不把錯誤頁給使用者 */
      }).catch(function () { return hit; });
      if (!hit) return fresh.then(function (r) { return r || Response.error(); });
      /* 有殼時網路最多等 2.5 秒：離線/弱網進站秒開舊殼，背景抓到新版下次生效，
         不再 network-first 無逾時卡白屏；線上正常時仍拿新版防混版。 */
      return Promise.race([fresh, new Promise(function (res) { setTimeout(function () { res(hit); }, 2500); })])
        .then(function (r) { return r || hit; });
    });
  }).catch(function () {
    /* caches.open 拋錯（quota/快取損壞/隱私模式）：降級直連網路，
       不讓 respondWith reject 把好網路變成錯誤頁。 */
    return fetch(e.request.url, { cache: isNav ? "no-store" : "no-cache" });
  }));
});
/* Periodic Background Sync（支援的瀏覽器）：背景觸發抓取快照確認可達，
   快照永不進快取（上方 fetch 直接放行），不假裝暖快取或完整掃描；
   iOS 不支援時靠後台掃描快照 + 本機快取。 */
self.addEventListener("periodicsync", function (e) {
  if (e.tag === "dh-snapshot") e.waitUntil(fetch("scan-snapshot.json?t=" + Date.now(), { cache: "no-store" }).catch(function () {}));
});

function cleanText(v, max) {
  return typeof v === "string" ? v.slice(0, max).replace(/[\uD800-\uDBFF]$/, "") : "";
}
function show(payload) {
  payload = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  var title = cleanText(payload.title, 120) || "cheng 數據獵手";
  var url = "./";
  try { var u = new URL(typeof payload.url === "string" ? payload.url : "./", self.location.href); if (u.origin === self.location.origin) url = u.href; } catch (err) {}
  return self.registration.showNotification(title, {
    body: cleanText(payload.body, 900),
    tag: cleanText(payload.tag, 80) || "data-hunter-signal",
    renotify: true,
    icon: "icon.svg",
    badge: "icon.svg",
    data: { url: url }
  });
}

/* 瀏覽器輪替訂閱（endpoint 變更）時後台存的是舊 endpoint，推不到。
   盡力以舊金鑰重訂，並通知使用者開設定複製新訂閱碼貼回綁定。 */
self.addEventListener("pushsubscriptionchange", function (e) {
  var oldSub = e.oldSubscription || null;
  var resub = e.newSubscription ? Promise.resolve(e.newSubscription)
    : (oldSub && oldSub.options && oldSub.options.applicationServerKey
        ? self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: oldSub.options.applicationServerKey })
        : Promise.reject(new Error("no old subscription key")));
  e.waitUntil(resub.catch(function () { return null; }).then(function () {
    return show({ title: "推播訂閱已更新｜cheng 數據獵手",
      body: "瀏覽器已換新訂閱，舊綁定收不到推播。請開本站設定 → 推播，複製新訂閱碼貼到 Muse 聊天重新綁定。",
      tag: "dh-push-resub", url: "./" });
  }));
});

self.addEventListener("push", function (e) {
  var payload = {};
  try { payload = e.data ? e.data.json() : {}; }
  catch (err) { payload = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(show(payload));
});

self.addEventListener("message", function (e) {
  if (e.data && e.data.type === "dh-skip-waiting") e.waitUntil(self.skipWaiting());
  if (e.data && e.data.type === "dh-local-notify") e.waitUntil(show(e.data.payload || {}));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var raw = (e.notification.data && e.notification.data.url) || "./";
  var url = "./";
  try { var u = new URL(raw, self.location.href); if (u.origin === self.location.origin) url = u.href; } catch (err) {}
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if ("focus" in list[i]) { if ("navigate" in list[i]) list[i].navigate(url).catch(function(){}); return list[i].focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
