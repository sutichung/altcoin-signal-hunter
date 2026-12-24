"use strict";
/* cheng 數據獵手 Service Worker：Web Push + 本機通知 + 殼層秒開。
   只快取同站靜態殼層（html/js/svg/manifest）stale-while-revalidate：
   進站先開舊殼、背景抓新版；行情 API 與 scan-snapshot.json 永不快取，
   訊號價位只來自即時掃描或標時間的快照，不拿舊頁面價位開單。 */
var SHELL_CACHE = "dh-shell-v1225-0050";
var SHELL = ["./", "index.html", "push.js", "push-config.js", "liq.js", "us-cfd.js", "news.js", "altcoin.js", "quant.js", "traders.js", "calibration.js", "knowledge.js", "agents.js", "congress.js", "context.js", "research.js", "forums.js", "models.js", "risk.js", "selfheal.js", "insights.js", "futures.js", "icon.svg", "manifest.webmanifest"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL_CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); })); /* 逐檔容錯：一檔失敗不拖垮整殼 */
  }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== SHELL_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("scan-snapshot.json") || url.pathname.endsWith("news-snapshot.json") || url.pathname.endsWith("altcoin-context.json") || url.pathname.endsWith("calibration-snapshot.json") || url.pathname.endsWith("knowledge-snapshot.json") || url.pathname.endsWith("traders-snapshot.json") || url.pathname.endsWith("version.json") || url.pathname.endsWith("universe-snapshot.json") || url.pathname.endsWith("congress-snapshot.json") || url.pathname.endsWith("options-snapshot.json") || url.pathname.endsWith("flow-snapshot.json") || url.pathname.endsWith("forums-snapshot.json") || url.pathname.endsWith("ensemble-snapshot.json") || url.pathname.endsWith("agents-snapshot.json") || url.pathname.endsWith("risk-snapshot.json") || url.pathname.endsWith("pump-snapshot.json") || url.pathname.endsWith("futures-snapshot.json") || url.pathname.endsWith("gaps-snapshot.json") || url.pathname.endsWith("tradingview-lite.txt")) return; /* 永遠抓最新 */
  /* 只快取殼層白名單：所有 snapshot/json/txt 永不進快取（防舊價位與敏感資料殘留） */
  if (!/\.(html|js|svg|webmanifest)$/.test(url.pathname) && !url.pathname.endsWith("/")) return;
  var isNav = e.request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("index.html");
  e.respondWith(caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (hit) {
      /* HTML 網路優先（no-store 繞過 Pages 10 分鐘快取）：書籤開到的一定是新版，離線才用殼 */
      var fresh = fetch(e.request.url, { cache: isNav ? "no-store" : "no-cache" }).then(function (res) {
        if (res && res.ok) cache.put(e.request, res.clone());
        return res;
      }).catch(function () { return hit; });
      if (!hit) return fresh.then(function (r) { return r || Response.error(); });
      /* 有殼時網路最多等 2.5 秒：離線/弱網進站秒開舊殼，背景抓到新版下次生效，
         不再 network-first 無逾時卡白屏；線上正常時仍拿新版防混版。 */
      return Promise.race([fresh, new Promise(function (res) { setTimeout(function () { res(hit); }, 2500); })])
        .then(function (r) { return r || hit; });
    });
  }));
});
/* Periodic Background Sync（支援的瀏覽器）：背景觸發抓取快照確認可達，
   快照永不進快取（上方 fetch 直接放行），不假裝暖快取或完整掃描；
   iOS 不支援時靠後台掃描快照 + 本機快取。 */
self.addEventListener("periodicsync", function (e) {
  if (e.tag === "dh-snapshot") e.waitUntil(fetch("scan-snapshot.json?t=" + Date.now(), { cache: "no-store" }).catch(function () {}));
});

function show(payload) {
  var title = payload.title || "cheng 數據獵手";
  return self.registration.showNotification(title, {
    body: payload.body || "",
    tag: payload.tag || "data-hunter-signal",
    renotify: true,
    icon: "icon.svg",
    badge: "icon.svg",
    data: { url: payload.url || "./" }
  });
}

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
  var url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if ("focus" in list[i]) { list[i].navigate(new URL(url,self.location.origin).origin===self.location.origin?url:"./"); return list[i].focus(); }
    }
    return self.clients.openWindow(new URL(url,self.location.origin).origin===self.location.origin?url:"./");
  }));
});
